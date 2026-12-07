$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Use Windows PowerShell's own modules even when launched by a newer shell.
foreach ($module in @('Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management')) {
    Import-Module (Join-Path $PSHOME "Modules/$module/$module.psd1")
}
$bootstrap = Join-Path $PSScriptRoot '../skills/manga-book-production/bootstrap.ps1'
. $bootstrap -LibraryOnly
$homePath = Join-Path $env:LOCALAPPDATA 'SuperFURU-Manga'
$runtime = Join-Path $homePath 'clip-runtime-v2'
$python = Join-Path $runtime 'tools/python.exe'
$receipt = Join-Path $runtime 'installed.json'
$probe = Join-Path $PSScriptRoot 'export_page.py'
$requirements = Join-Path $PSScriptRoot 'requirements.txt'
# Official CPython x64 NuGet distribution. No Python Launcher, registry or PATH changes.
$pin = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'runtime.json') -Raw | ConvertFrom-Json
$pythonVersion = $pin.version
$pythonHash = $pin.sha256
if ($pythonVersion -notmatch '\A3\.13\.\d+\z' -or $pythonHash -notmatch '\A[a-f0-9]{64}\z') { throw 'Invalid CPython runtime pin.' }
$pythonUrl = "https://api.nuget.org/v3-flatcontainer/python/$pythonVersion/python.$pythonVersion.nupkg"

function Test-ClipRuntime([string]$Executable) {
    if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { return $false }
    Assert-PlainPath $Executable
    $ErrorActionPreference = 'Continue'
    $result = & $Executable -I -B $probe --probe 2>$null
    return $LASTEXITCODE -eq 0 -and $result -eq 'ready'
}

function Test-ManagedClipRuntime([string]$InstallKey) {
    if (-not (Test-Path -LiteralPath $receipt -PathType Leaf)) { return $false }
    Assert-PlainPath $receipt
    Assert-PlainPath $python
    try {
        $installed = Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json
        return $installed.installKey -eq $InstallKey -and
            (Test-Path -LiteralPath $python -PathType Leaf) -and
            (Get-FileHash -LiteralPath $python).Hash -eq $installed.pythonSha256 -and
            (Test-ClipRuntime $python)
    } catch {
        return $false
    }
}

$mutex = $null
$held = $false
$pending = $null
$archive = $null
try {
    Assert-PlainPath $homePath
    New-Item -ItemType Directory -Path $homePath -Force | Out-Null
    $installKey = "$pythonHash-$((Get-FileHash -LiteralPath $requirements).Hash)"
    $pathHash = Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($homePath.ToLowerInvariant())))
    $mutex = New-Object Threading.Mutex($false, ('Local\SuperFURU-Manga-Clip-'+$pathHash.Hash))
    try { $held = $mutex.WaitOne(240000) } catch [Threading.AbandonedMutexException] { $held = $true }
    if (-not $held) { throw 'Another CLIP setup is still running. Wait for it to finish, then start the app again.' }
    if (Test-ManagedClipRuntime $installKey) {
        Write-MangaStatus 'CLIP runtime is ready.'
        exit 0
    }
    $nazoriHome = Join-Path $env:LOCALAPPDATA 'NazoriKun'
    $otherRuntimes = @(
        Get-ChildItem -LiteralPath $nazoriHome -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '^clip-runtime-3[.]13[.][0-9]+-[0-9]+$' -and
                -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
            Sort-Object Name -Descending |
            ForEach-Object { Join-Path $_.FullName 'python.exe' }
        foreach ($app in @('SuperFURU-Manga', 'NazoriKun')) {
            Join-Path $env:LOCALAPPDATA "$app/clip-runtime-v1/Scripts/python.exe"
        }
        Get-Command python.exe -CommandType Application -All -ErrorAction SilentlyContinue |
            Where-Object { $_.Source -notmatch '[\\/]WindowsApps[\\/]' } |
            ForEach-Object Source
    )
    foreach ($existing in ($otherRuntimes | Select-Object -Unique)) {
        try { $compatible = Test-ClipRuntime $existing } catch { $compatible = $false }
        if ($compatible) {
            Write-MangaStatus 'Reusing an installed Python with compatible CLIP libraries.'
            exit 0
        }
    }

    $id = [Guid]::NewGuid().ToString()
    $archive = Join-Path $homePath "clip-$id.nupkg"
    $pending = Join-Path $homePath "clip-$id.pending"
    Write-MangaStatus 'Downloading the official Python runtime for CLIP export...'
    Invoke-WebRequest -Uri $pythonUrl -OutFile $archive -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 120
    if ((Get-FileHash -LiteralPath $archive).Hash -ne $pythonHash) { throw 'The official Python archive failed its SHA-256 check.' }
    Write-MangaStatus 'Python download verified. Extracting the CLIP runtime...'
    Expand-VerifiedArchive $archive $pending
    $stagedPython = Join-Path $pending 'tools/python.exe'
    Write-MangaStatus 'Installing verified CLIP dependencies...'
    $env:PIP_CONFIG_FILE = 'NUL'
    & $stagedPython -I -B -m pip --isolated --disable-pip-version-check --no-input --no-cache-dir install --no-index --only-binary=:all: --require-hashes --no-warn-script-location --timeout 30 --retries 2 -r $requirements |
        ForEach-Object { [Console]::Error.WriteLine($_) }
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the verified CLIP dependencies.' }
    if (-not (Test-ClipRuntime $stagedPython)) { throw 'Could not verify the installed CLIP runtime.' }
    @{ installKey = $installKey; pythonSha256 = (Get-FileHash -LiteralPath $stagedPython).Hash } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $pending 'installed.json') -Encoding ascii
    Assert-PlainPath $runtime
    if (Test-Path -LiteralPath $runtime) {
        # An interrupted or mismatched install must never be reused.
        Move-Item -LiteralPath $runtime -Destination (Join-Path $homePath "clip-$id.previous")
    }
    Move-Item -LiteralPath $pending -Destination $runtime
    Write-MangaStatus 'CLIP runtime is ready.'
} catch {
    Write-MangaStatus ("CLIP setup failed: "+$_.Exception.Message)
    exit 1
} finally {
    if ($archive -and (Test-Path -LiteralPath $archive)) { Remove-Item -LiteralPath $archive -Force }
    if ($pending -and (Test-Path -LiteralPath $pending)) {
        Assert-Contained $homePath $pending
        Assert-PlainPath $pending
        Remove-Item -LiteralPath $pending -Recurse -Force
    }
    if ($held) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
