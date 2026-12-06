$ErrorActionPreference = 'Stop'
$homePath = Join-Path $env:LOCALAPPDATA 'SuperFURU-Manga'
$runtime = Join-Path $homePath 'clip-runtime-v1'
$python = Join-Path $runtime 'Scripts/python.exe'
$probe = Join-Path $PSScriptRoot 'export_page.py'
$lock = $null
function Test-ClipRuntime {
    $ErrorActionPreference = 'Continue'
    $result = & $python -I -B $probe --probe 2>$null
    return $LASTEXITCODE -eq 0 -and $result -eq 'ready'
}
function Test-LauncherVersion([string]$version) {
    $ErrorActionPreference = 'Continue'
    & py.exe $version -c "import struct; assert struct.calcsize('P') == 8" *> $null
    return $LASTEXITCODE -eq 0
}
try {
    New-Item -ItemType Directory -Path $homePath -Force | Out-Null
    $lockPath = Join-Path $homePath '.clip-setup.lock'
    $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
    if (Test-Path -LiteralPath $python) {
        if (Test-ClipRuntime) {
            Write-Host 'CLIP runtime is ready.'
            exit 0
        }
    }
    $selected = $null
    foreach ($version in @('-3.13', '-3.12', '-3.11', '-3.10')) {
        if (Test-LauncherVersion $version) { $selected = $version; break }
    }
    if (-not $selected) { throw 'Install 64-bit Python 3.10 through 3.13 with the Windows Python Launcher.' }
    & py.exe $selected -m venv $runtime
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the CLIP runtime.' }
    & $python -m pip --disable-pip-version-check install --only-binary=:all: -r (Join-Path $PSScriptRoot 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the CLIP runtime dependencies.' }
    if (-not (Test-ClipRuntime)) {
        throw 'Could not verify the installed CLIP runtime.'
    }
    Write-Host 'CLIP runtime is ready.'
} finally {
    if ($lock) { $lock.Dispose() }
}
