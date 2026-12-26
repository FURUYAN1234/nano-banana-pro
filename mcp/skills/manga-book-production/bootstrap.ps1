[CmdletBinding()]
param(
 [string]$InstallRoot=(Join-Path $env:LOCALAPPDATA 'SuperFURU-Manga'),
 [string]$Workspace,
 [string]$DownloadsDirectory,
 [int]$Port=45931,
 [switch]$NoOpen,
 [switch]$NoShortcut,
 [switch]$Stdio,
 [switch]$InstallOnly,
 [switch]$Update,
 [switch]$StopOnly,
 [switch]$LibraryOnly
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
# An AI client may inherit PowerShell 7's module path while launching Windows
# PowerShell 5.1. Load this host's built-in modules, without changing user paths.
foreach($module in @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Management')){Import-Module (Join-Path $PSHOME ('Modules/'+$module+'/'+$module+'.psd1')) -ErrorAction Stop}
$script:Repository='FURUYAN1234/nano-banana-pro'
$script:AssetName='SuperFURU-Manga-MCP.zip'
$script:LauncherRevision=6
function Write-MangaStatus([string]$Message){
 # Keep stdout exclusively for the MCP stdio protocol and function results.
 [Console]::Error.WriteLine(('[{0:HH:mm:ss}] {1}' -f (Get-Date),$Message))
}
function Write-MangaFileProgress([string]$Activity,[int]$Done,[int]$Total){
 $percent=if($Total -gt 0){[int][Math]::Floor(100.0*$Done/$Total)}else{100}
 Write-MangaStatus ('{0}: {1}/{2} ({3}%)' -f $Activity,$Done,$Total,$percent)
}
function Get-MangaReparseTag([string]$Path){
 if(-not ('MangaReparseMetadata' -as [type])){
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class MangaReparseMetadata {
 [StructLayout(LayoutKind.Sequential)] struct TagInfo { public uint Attributes; public uint Tag; }
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
 static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll", SetLastError=true)]
 static extern bool GetFileInformationByHandleEx(SafeFileHandle handle,int kind,out TagInfo info,uint size);
 public static uint ReadTag(string path) {
  using(var handle=CreateFileW(path,0,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
   if(handle.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
   TagInfo info;
   if(!GetFileInformationByHandleEx(handle,9,out info,8)) throw new Win32Exception(Marshal.GetLastWin32Error());
   return info.Tag;
  }
 }
}
'@
 }
 return [MangaReparseMetadata]::ReadTag($Path)
}
function Test-MangaCloudTag([uint32]$Tag){
 # Microsoft CLOUD and CLOUD_1..F tags are not name-surrogate links.
 return (($Tag -band [uint32]4294905855) -eq [uint32]2415919130)
}
function Assert-PlainPath([string]$Path,[switch]$AllowCloudDirectories,[switch]$AllowCloudShortcutLeaf){
 $leaf=[IO.Path]::GetFullPath($Path);$cursor=$leaf
 while($cursor){
  $item=Get-Item -LiteralPath $cursor -Force -ErrorAction SilentlyContinue
  if($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   $cloudCandidate=($AllowCloudDirectories -and $item.PSIsContainer) -or ($AllowCloudShortcutLeaf -and -not $item.PSIsContainer -and $cursor -eq $leaf -and [IO.Path]::GetExtension($cursor) -eq '.lnk')
   if(-not $cloudCandidate -or -not(Test-MangaCloudTag (Get-MangaReparseTag $cursor))){throw "Linked or unsupported reparse paths are not allowed: $cursor"}
  }
  $parent=[IO.Path]::GetDirectoryName($cursor);if($parent -eq $cursor){break};$cursor=$parent
 }
}
function Get-CanonicalPath([string]$Path){[IO.Path]::GetFullPath($Path).TrimEnd('\','/')}
function Assert-Contained([string]$Root,[string]$Path){
 $r=Get-CanonicalPath $Root;$p=Get-CanonicalPath $Path
 if(-not $p.StartsWith($r+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Archive path escapes its version directory.'}
}
function Expand-VerifiedArchive([string]$Archive,[string]$Destination){
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 Assert-PlainPath $Destination
 if(Test-Path -LiteralPath $Destination){throw 'Extraction destination must be new.'}
 $zip=[IO.Compression.ZipFile]::OpenRead($Archive)
 try{
  foreach($entry in $zip.Entries){
   if($entry.FullName -match '(^[\\/]|:|[\x00-\x1f]|(^|[\\/])\.\.([\\/]|$))' -or (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000){throw 'Unsafe archive entry.'}
   Assert-Contained $Destination (Join-Path $Destination $entry.FullName)
  }
 }finally{$zip.Dispose()}
 [IO.Compression.ZipFile]::ExtractToDirectory($Archive,$Destination)
}
function Read-VerifiedInstall([string]$Directory,[switch]$MetadataOnly){
 Assert-PlainPath $Directory
 $receipt=Join-Path $Directory 'verified-install.json'
 if(-not(Test-Path -LiteralPath $receipt -PathType Leaf)){return $null}
 Assert-PlainPath $receipt
 $r=Get-Content -LiteralPath $receipt -Raw|ConvertFrom-Json
 if($r.repository -ne $script:Repository -or $r.tag -notmatch '^v\d+\.\d+\.\d+$'){throw 'Invalid verified installation receipt.'}
 foreach($required in @('package.json','mcp/src/service.mjs','mcp/src/http-stdio-adapter.mjs','dist/index.html')){
  if($r.files.PSObject.Properties.Name -notcontains $required){throw 'Verified installation receipt is missing required file hashes.'}
  $file=Join-Path $Directory $required;Assert-Contained $Directory $file;Assert-PlainPath $file
  if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw 'Installed release is incomplete.'}
 }
 $pkg=Get-Content -LiteralPath (Join-Path $Directory 'package.json') -Raw|ConvertFrom-Json
 if(('v'+$pkg.version) -ne $r.tag){throw 'Installed package version differs from the release tag.'}
 # Startup checks the installed version and entry files. Archive integrity is
 # checked on download; full file hashing is an explicit diagnostic only.
 if($MetadataOnly){return $r}
 $properties=@($r.files.PSObject.Properties);$verified=0;$nextReport=[DateTime]::UtcNow.AddSeconds(3)
 Write-MangaFileProgress ('ファイルを検証中 / Verifying '+$r.tag) 0 $properties.Count
 foreach($property in $properties){
  $file=Join-Path $Directory $property.Name;Assert-Contained $Directory $file;Assert-PlainPath $file
  if(-not(Test-Path -LiteralPath $file -PathType Leaf) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne $property.Value){throw 'Verified installed files changed.'}
  $verified++
  if($verified -eq $properties.Count -or [DateTime]::UtcNow -ge $nextReport){Write-MangaFileProgress ('ファイルを検証中 / Verifying '+$r.tag) $verified $properties.Count;$nextReport=[DateTime]::UtcNow.AddSeconds(3)}
 }
 return $r
}
function Test-MangaServiceOrigin([string]$Origin){
 if($Origin -cnotmatch '\Ahttp://127\.0\.0\.1:([1-9][0-9]{0,4})\z'){return $false}
 return [int]$Matches[1] -le 65535
}
function Read-LiveService([string]$Root){
 $file=Join-Path $Root 'local-service.json'
 if(-not(Test-Path -LiteralPath $file -PathType Leaf)){return $null}
 Assert-PlainPath $Root;Assert-PlainPath $file
 try{
  $r=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json
  if(-not(Test-MangaServiceOrigin $r.origin) -or $r.contractVersion -ne 1 -or (Get-CanonicalPath $r.workspace) -ne (Get-CanonicalPath $Root)){return $null}
  # Windows PowerShell can transparently replay a POST on a reused socket
  # when the service disconnects. Keep the probe and ticket issuance separate.
  $health=Invoke-RestMethod -Uri ($r.origin+'/health') -Headers @{Authorization=('Bearer '+$r.token)} -DisableKeepAlive -TimeoutSec 3 -MaximumRedirection 0
  if($health.instanceId -ne $r.instanceId -or $health.pid -ne $r.pid -or $health.workspace -ne $r.workspace -or $health.appVersion -ne $r.appVersion){return $null}
  return $r
 }catch{return $null}
}
function Open-MangaManualPage($Live){
 if(-not(Test-MangaServiceOrigin $Live.origin)){throw 'Invalid local manga service origin.'}
 $plainUrl=$Live.origin+'/nano-banana-pro/'
 $launchUrl=$plainUrl
 try{
  $page=Invoke-RestMethod -Uri ($Live.origin+'/service/manual-page') -Method Post -Headers @{Authorization=('Bearer '+$Live.token)} -DisableKeepAlive -TimeoutSec 5 -MaximumRedirection 0
  $urlProperty=if($page -is [pscustomobject]){$page.PSObject.Properties['url']}
  $ticketPrefix=$plainUrl+'#exportTicket='
  # Accept only the exact application path and its short-lived ticket.
  if(-not $urlProperty -or $urlProperty.Value -isnot [string] -or
   $urlProperty.Value -cnotmatch ('\A'+[regex]::Escape($ticketPrefix)+'[A-Za-z0-9_-]{43}\z') -or
   $urlProperty.Value -ceq ($ticketPrefix+$Live.token)){
   throw 'Invalid manual page destination.'
  }
  $launchUrl=$urlProperty.Value
 }catch{
  $response=$_.Exception.PSObject.Properties['Response']
  # Older verified services can still open their ordinary browser page.
  if(-not $response -or -not $response.Value -or [int]$response.Value.StatusCode -notin @(404,405)){
   throw 'Could not obtain a verified manual page from the local manga service.'
  }
 }
 Write-MangaStatus 'ブラウザーを開いています / Opening the browser'
 try{Start-Process $launchUrl}catch{throw 'Could not open the local manga page in the browser.'}
}
function Get-NodeExecutable([string]$Root){
 Write-MangaStatus '実行環境を確認中 / Checking Node.js'
 $cmd=Get-Command node.exe -ErrorAction SilentlyContinue
 if($cmd -and (Test-Path -LiteralPath (Join-Path (Split-Path $cmd.Source) 'node_modules/npm/bin/npm-cli.js') -PathType Leaf)){
  $v=[version]'0.0'
  if([version]::TryParse(((& $cmd.Source -p 'process.versions.node')|Select-Object -Last 1),[ref]$v) -and
     (($v.Major -eq 20 -and $v -ge [version]'20.19.0') -or $v -ge [version]'22.12.0')){return $cmd.Source}
 }
 $runtime=Join-Path $Root 'node';Assert-PlainPath $runtime;New-Item -ItemType Directory -Path $runtime -Force|Out-Null
 foreach($installed in (Get-ChildItem -LiteralPath $runtime -Directory|Where-Object {$_.Name -match '^node-v\d+\.\d+\.\d+-win-x64$'}|Sort-Object Name -Descending)){
  $candidate=Join-Path $installed.FullName 'node.exe';$receipt=Join-Path $installed.FullName 'portable-node-sha256.txt'
  if((Test-Path -LiteralPath $candidate -PathType Leaf) -and (Test-Path -LiteralPath $receipt -PathType Leaf) -and
     (Test-Path -LiteralPath (Join-Path $installed.FullName 'node_modules/npm/bin/npm-cli.js') -PathType Leaf)){
   Assert-PlainPath $candidate;Assert-PlainPath $receipt
   if((Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash -eq (Get-Content -LiteralPath $receipt -Raw).Trim()){
    $candidateVersion=[version](($installed.Name -replace '^node-v','') -replace '-win-x64$','')
    if(($candidateVersion.Major -eq 20 -and $candidateVersion -ge [version]'20.19.0') -or $candidateVersion -ge [version]'22.12.0'){return $candidate}
   }
  }
 }
 Write-MangaStatus '必要な実行環境を公式サイトで確認中 / Checking the official Node.js runtime'
 $releases=Invoke-RestMethod 'https://nodejs.org/dist/index.json'
 $release=$releases|Where-Object {$_.lts -and $_.files -contains 'win-x64-zip'}|Select-Object -First 1
 if(-not $release -or $release.version -notmatch '^v\d+\.\d+\.\d+$'){throw 'No official portable Node LTS was found.'}
 $name='node-'+$release.version+'-win-x64';$dest=Join-Path $runtime $name;$exe=Join-Path $dest 'node.exe'
 $id=[Guid]::NewGuid().ToString();$archive=Join-Path $runtime ($id+'.zip');$base='https://nodejs.org/dist/'+$release.version+'/'
 $sums=(Invoke-WebRequest ($base+'SHASUMS256.txt') -UseBasicParsing).Content
 $line=($sums -split "`n"|Where-Object {$_ -match ('^[a-fA-F0-9]{64}\s+'+[regex]::Escape($name+'.zip')+'\s*$')}|Select-Object -First 1)
 if(-not $line){throw 'Official Node checksum is missing.'}
 $stage=Join-Path $runtime ($id+'.pending')
 try{
  Write-MangaStatus '実行環境をダウンロード中 / Downloading Node.js'
  Invoke-WebRequest ($base+$name+'.zip') -OutFile $archive -UseBasicParsing
  if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne ($line -split '\s+')[0]){throw 'Portable Node checksum mismatch.'}
  Expand-VerifiedArchive $archive $stage
  $stagedRuntime=Join-Path $stage $name
  (Get-FileHash -LiteralPath (Join-Path $stagedRuntime 'node.exe') -Algorithm SHA256).Hash |
   Set-Content -LiteralPath (Join-Path $stagedRuntime 'portable-node-sha256.txt') -Encoding ascii
  Assert-PlainPath $dest
  if(Test-Path -LiteralPath $dest){Move-Item -LiteralPath $dest -Destination (Join-Path $runtime ($id+'.previous'))}
  Move-Item -LiteralPath $stagedRuntime -Destination $dest
 }finally{
  if(Test-Path -LiteralPath $archive){Remove-Item -LiteralPath $archive -Force}
  if(Test-Path -LiteralPath $stage){Assert-Contained $runtime $stage;Assert-PlainPath $stage;Remove-Item -LiteralPath $stage -Recurse -Force}
 }
 return $exe
}
function Invoke-MangaNpmCi([string]$Node,[string]$Npm,[string]$Scope){
 # On Windows, npm returns libuv's ECONNRESET exit code when a download is interrupted.
 for($attempt=1;$attempt -le 3;$attempt++){
  & $Node $Npm ci --ignore-scripts | ForEach-Object { [Console]::Error.WriteLine($_) }
  $exitCode=$LASTEXITCODE
  if($exitCode -eq 0){return}
  if($exitCode -ne -4077 -or $attempt -eq 3){throw "$Scope clean dependency install failed (npm exit $exitCode)."}
  Write-MangaStatus ("$Scope の通信が切断されたため再試行します / Connection reset, retrying " + ($attempt+1) + '/3')
  Start-Sleep -Seconds $attempt
 }
}
function Install-OfficialRelease([string]$Root,[string]$Node){
 $versions=Join-Path $Root 'versions';Assert-PlainPath $versions;New-Item -ItemType Directory -Path $versions -Force|Out-Null
 Write-MangaStatus '最新版を確認中 / Checking for updates'
 $release=Invoke-RestMethod ('https://api.github.com/repos/'+$script:Repository+'/releases/latest') -Headers @{'User-Agent'='SuperFURU-Manga-Launcher';Accept='application/vnd.github+json'}
 if($release.draft -or $release.prerelease -or $release.tag_name -notmatch '^v\d+\.\d+\.\d+$'){throw 'Latest release is not a stable version.'}
 $asset=$release.assets|Where-Object {$_.name -eq $script:AssetName}|Select-Object -First 1
 if(-not $asset -or $asset.digest -notmatch '^sha256:[a-fA-F0-9]{64}$'){throw 'The official latest release does not yet provide a verifiable MCP package.'}
 $expectedUrl='https://github.com/'+$script:Repository+'/releases/download/'+$release.tag_name+'/'+$script:AssetName
 if($asset.browser_download_url -ne $expectedUrl){throw 'Release asset URL does not match the official repository/tag.'}
 $destination=Join-Path $versions $release.tag_name
 if(Test-Path -LiteralPath $destination){if(-not(Read-VerifiedInstall $destination -MetadataOnly)){throw 'Existing installation has no verification receipt.'};Write-MangaStatus ('最新版が導入済みです / Already installed: '+$release.tag_name);return $destination}
 $archive=Join-Path $Root ([Guid]::NewGuid().ToString()+'.zip')
 $stage=Join-Path $versions ([Guid]::NewGuid().ToString()+'.pending')
 try{
  Write-MangaStatus ('アプリをダウンロード中 / Downloading '+$release.tag_name)
  Invoke-WebRequest $expectedUrl -OutFile $archive -UseBasicParsing
  if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $asset.digest.Substring(7).ToLowerInvariant()){throw 'Release archive SHA-256 mismatch.'}
  Write-MangaStatus 'ダウンロードの検証完了。展開中 / Download verified; extracting'
  Expand-VerifiedArchive $archive $stage
  return Complete-MangaInstall $stage $destination $release.tag_name $Node $asset.digest.Substring(7)
 }finally{
  if(Test-Path -LiteralPath $stage){Assert-Contained $versions $stage;Assert-PlainPath $stage;Remove-Item -LiteralPath $stage -Recurse -Force}
  if(Test-Path -LiteralPath $archive){Remove-Item -LiteralPath $archive -Force}
 }
}
function Install-BundledRelease([string]$Root,[string]$Node,[string]$Bundle){
 Assert-PlainPath $Bundle
 $manifest=Join-Path $Bundle 'SHA256SUMS.json';Assert-PlainPath $manifest
 $manifestHash=(Get-FileHash -LiteralPath $manifest).Hash.ToLowerInvariant()
 $inventory=Get-Content -LiteralPath $manifest -Raw -Encoding UTF8|ConvertFrom-Json
 if($inventory.schemaVersion -ne 1 -or $inventory.algorithm -ne 'sha256'){throw 'The extracted ZIP has an unsupported package manifest.'}
 $pkg=Join-Path $Bundle 'package.json';Assert-PlainPath $pkg
 $tag='v'+(Get-Content -LiteralPath $pkg -Raw -Encoding UTF8|ConvertFrom-Json).version
 if($tag -notmatch '^v\d+\.\d+\.\d+$'){throw 'The extracted ZIP has an invalid app version.'}
 $versions=Join-Path $Root 'versions';Assert-PlainPath $versions;New-Item -ItemType Directory -Path $versions -Force|Out-Null
 $destination=Join-Path $versions $tag
 if(Test-Path -LiteralPath $destination){
  $installed=Read-VerifiedInstall $destination -MetadataOnly
  if(-not $installed -or $installed.files.PSObject.Properties.Name -notcontains 'SHA256SUMS.json' -or $installed.files.'SHA256SUMS.json' -ne $manifestHash){
   throw 'The installed version differs from the extracted ZIP. Use the official matching ZIP or an empty installation directory.'
  }
  Write-MangaStatus ('Already installed: '+$tag)
  return $destination
 }
 $stage=Join-Path $versions ([Guid]::NewGuid().ToString()+'.pending')
 New-Item -ItemType Directory -Path $stage | Out-Null
 try{
  Write-MangaStatus ('Verifying the extracted application ZIP: '+$tag)
  foreach($file in $inventory.files.PSObject.Properties){
   if($file.Name -match '(^[\\/]|[\\:\x00-\x1f]|(^|/)\.\.?(/|$)|/$|//)' -or
      $file.Name -ieq 'SHA256SUMS.json' -or $file.Value -cnotmatch '\A[a-f0-9]{64}\z'){throw 'Unsafe extracted package manifest entry.'}
   $source=Join-Path $Bundle $file.Name;$target=Join-Path $stage $file.Name
   Assert-Contained $Bundle $source;Assert-PlainPath $source;Assert-Contained $stage $target
   New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($target)) -Force | Out-Null
   [IO.File]::Copy($source,$target)
   if((Get-FileHash -LiteralPath $target).Hash -ne $file.Value){throw ('Extracted package file failed its SHA-256 check: '+$file.Name)}
  }
  $targetManifest=Join-Path $stage 'SHA256SUMS.json'
  [IO.File]::Copy($manifest,$targetManifest)
  if((Get-FileHash -LiteralPath $targetManifest).Hash -ne $manifestHash){throw 'The extracted package manifest changed during installation.'}
  return Complete-MangaInstall $stage $destination $tag $Node
 }finally{
  if(Test-Path -LiteralPath $stage){Assert-Contained $versions $stage;Assert-PlainPath $stage;Remove-Item -LiteralPath $stage -Recurse -Force}
 }
}
function Complete-MangaInstall([string]$Stage,[string]$Destination,[string]$Tag,[string]$Node,[string]$ArchiveSha256){
 $required=@('package.json','package-lock.json','dist/index.html','dist/mcp-runtime.json','mcp/package.json','mcp/package-lock.json','mcp/src/service.mjs','mcp/src/http-stdio-adapter.mjs','mcp/skills/manga-book-production/SKILL.md','mcp/skills/manga-book-production/compatibility.json')
 if(Test-Path -LiteralPath (Join-Path $stage 'mcp/clip/runtime.json')){
  $required+=@('mcp/clip/runtime.json','mcp/clip/setup.ps1','mcp/clip/requirements.txt','mcp/clip/export_page.py','mcp/skills/manga-book-production/bootstrap.ps1')
 }
 foreach($name in $required){$file=Join-Path $stage $name;Assert-PlainPath $file;if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "MCP archive missing required file: $name"}}
 $pkg=Get-Content -LiteralPath (Join-Path $stage 'package.json') -Raw|ConvertFrom-Json
 $stamp=Get-Content -LiteralPath (Join-Path $stage 'dist/mcp-runtime.json') -Raw|ConvertFrom-Json
 if(('v'+$pkg.version) -ne $Tag -or $stamp.appVersion -ne $pkg.version -or $stamp.contractVersion -ne 1){throw 'Release package/build version or contract mismatch.'}
 $compatibility=Get-Content -LiteralPath (Join-Path $stage 'mcp/skills/manga-book-production/compatibility.json') -Raw|ConvertFrom-Json
 if($compatibility.contractVersion -ne 1 -or [version]$pkg.version -lt [version]$compatibility.minimumAppVersion){throw 'The package is not compatible with the bundled production skill.'}
 $npm=Join-Path (Split-Path $Node) 'node_modules/npm/bin/npm-cli.js'
 if(-not(Test-Path -LiteralPath $npm)){throw 'A matching npm installation is required.'}
 Push-Location $stage
 try{
  Write-MangaStatus '必要な部品をインストール中 / Installing dependencies'
  Invoke-MangaNpmCi $Node $npm 'Root'
  Push-Location (Join-Path $stage 'mcp')
  try{Invoke-MangaNpmCi $Node $npm 'MCP'}finally{Pop-Location}
  Write-MangaStatus 'アプリの準備状態を確認中 / Checking the application build'
  $verify="import {readRuntimeBuild} from './mcp/src/runtime-build.mjs'; const result=await readRuntimeBuild(process.cwd(),process.cwd()+'/dist'); if(!result.current)process.exitCode=2;"
  & $Node --input-type=module -e $verify
  if($LASTEXITCODE -ne 0){
   & $Node $npm run mcp:build|ForEach-Object{[Console]::Error.WriteLine($_)}
   if($LASTEXITCODE -ne 0){throw 'The verified source could not build a current runtime.'}
   & $Node --input-type=module -e $verify
   if($LASTEXITCODE -ne 0){throw 'Runtime fingerprint verification failed after initialization.'}
  }
 }finally{Pop-Location}
 $files=[ordered]@{}
 Write-MangaStatus 'インストール情報を保存中 / Recording the installed version'
 foreach($name in $required){$files[$name]=(Get-FileHash -LiteralPath (Join-Path $stage $name) -Algorithm SHA256).Hash.ToLowerInvariant()}
 $manifest=Join-Path $stage 'SHA256SUMS.json'
 if(Test-Path -LiteralPath $manifest -PathType Leaf){$files['SHA256SUMS.json']=(Get-FileHash -LiteralPath $manifest -Algorithm SHA256).Hash.ToLowerInvariant()}
 @{repository=$script:Repository;tag=$Tag;archiveSha256=$ArchiveSha256;files=$files}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $stage 'verified-install.json') -Encoding utf8
 Move-Item -LiteralPath $stage -Destination $destination
 return $destination
}
function Initialize-MangaClip([string]$VersionDirectory){
 if(-not(Test-Path -LiteralPath (Join-Path $VersionDirectory 'mcp/clip/runtime.json') -PathType Leaf)){return}
 $receipt=Read-VerifiedInstall $VersionDirectory -MetadataOnly
 if(-not $receipt){throw 'CLIP setup requires a verified application installation.'}
 foreach($name in @('mcp/clip/runtime.json','mcp/clip/setup.ps1','mcp/clip/requirements.txt','mcp/clip/export_page.py','mcp/skills/manga-book-production/bootstrap.ps1')){
  $file=Join-Path $VersionDirectory $name;Assert-PlainPath $file
  if($receipt.files.PSObject.Properties.Name -notcontains $name -or (Get-FileHash -LiteralPath $file).Hash -ne $receipt.files.PSObject.Properties[$name].Value){
   throw ('A CLIP setup file changed: '+$name)
  }
 }
 Write-MangaStatus 'CLIP保存の準備を確認中 / Checking CLIP export'
 $setup=Join-Path $VersionDirectory 'mcp/clip/setup.ps1'
 & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $setup
 if($LASTEXITCODE -ne 0){throw 'CLIP setup failed. Check your connection and run start_app.bat again.'}
}
function Get-MangaDesktopDirectory { [Environment]::GetFolderPath('Desktop') }
function Sync-MangaClientSkill([string]$VersionDirectory,[string]$Root,[string]$Node){
 $updater=Join-Path $VersionDirectory 'mcp/src/client-skill-update.mjs'
 if(-not(Test-Path -LiteralPath $updater -PathType Leaf)){return}
 try{
  Assert-PlainPath $updater
  $receipt=Read-VerifiedInstall $VersionDirectory -MetadataOnly
  if(-not $receipt){throw 'The skill source has no verified release receipt.'}
  $manifest=Join-Path $VersionDirectory 'SHA256SUMS.json';Assert-PlainPath $manifest
  if($receipt.files.PSObject.Properties.Name -contains 'SHA256SUMS.json' -and (Get-FileHash -LiteralPath $manifest).Hash -ne $receipt.files.'SHA256SUMS.json'){throw 'The verified package manifest changed.'}
  $expected=(Get-Content -LiteralPath $manifest -Raw -Encoding UTF8|ConvertFrom-Json).files.'mcp/src/client-skill-update.mjs'
  if($expected -notmatch '^[a-f0-9]{64}$' -or (Get-FileHash -LiteralPath $updater).Hash -ne $expected){throw 'The packaged skill updater changed.'}
  if(-not $Node){$Node=Get-NodeExecutable $Root}
  & $Node $updater
  if($LASTEXITCODE -ne 0){throw 'See the client skill update message above.'}
 }catch{Write-MangaStatus ('スキルの更新に失敗しました / Client skill update failed: '+$_.Exception.Message)}
}
function Set-OwnedShortcut([string]$Launcher){
 try{
  $desktop=Get-MangaDesktopDirectory
  if(-not $desktop -or -not(Test-Path -LiteralPath $desktop -PathType Container)){[Console]::Error.WriteLine('Desktop is unavailable; no shortcut was created. The app can still start.');return}
  $file=Join-Path $desktop 'Super FURU Manga MCP.lnk';Assert-PlainPath $file -AllowCloudDirectories -AllowCloudShortcutLeaf
  $shell=New-Object -ComObject WScript.Shell;$link=$shell.CreateShortcut($file)
  if(Test-Path -LiteralPath $file){if($link.Description -ne 'SuperFURU Manga managed launcher'){[Console]::Error.WriteLine('An unrelated Desktop shortcut already exists; it was preserved.');return}}
  $link.TargetPath=$Launcher;$link.WorkingDirectory=Split-Path $Launcher;$link.Description='SuperFURU Manga managed launcher';$link.Save()
 }catch{[Console]::Error.WriteLine('Desktop shortcut was not created; existing files were preserved. The app can still start. '+$_.Exception.Message)}
}
function Find-VerifiedMangaInstall([string]$Root){
 $versions=Join-Path $Root 'versions'
 Assert-PlainPath $versions
 if(-not(Test-Path -LiteralPath $versions -PathType Container)){return $null}
 $candidates=Get-ChildItem -LiteralPath $versions -Directory |
  Where-Object {$_.Name -match '^v\d+\.\d+\.\d+$'} |
  Sort-Object {[version]$_.Name.Substring(1)} -Descending
 foreach($candidate in $candidates){
  try{
   if(Read-VerifiedInstall $candidate.FullName -MetadataOnly){return $candidate.FullName}
  }catch{
   # Ignore incomplete or invalid installations and check the next local version.
  }
 }
 return $null
}
function Start-MangaLauncher {
 Write-MangaStatus 'AI四コマの起動準備中 / Preparing Super FURU Manga'
 $root=Get-CanonicalPath $InstallRoot;Assert-PlainPath $root;New-Item -ItemType Directory -Path $root -Force|Out-Null
 if(-not(Test-Path -LiteralPath $root -PathType Container)){throw 'The installation path must be a directory.'}
 if(-not $Workspace){$script:Workspace=Join-Path $root 'workspace'}
 $ws=Get-CanonicalPath $Workspace;Assert-PlainPath $ws;New-Item -ItemType Directory -Path $ws -Force|Out-Null
 # A live service always wins over updates, even when it is idle.
 Write-MangaStatus '起動済みのアプリを確認中 / Checking for a running app'
 $live=Read-LiveService $ws
 if($live -and ($Update -or $StopOnly)){
  $health=Invoke-RestMethod -Uri ($live.origin+'/health') -Headers @{Authorization=('Bearer '+$live.token)} -TimeoutSec 3
  if($health.connected -or $health.activeJobs -gt 0){throw 'Disconnect MCP and wait for active jobs before explicitly stopping/updating the service.'}
  $null=Invoke-RestMethod -Uri ($live.origin+'/service/stop') -Method Post -Headers @{Authorization=('Bearer '+$live.token)} -TimeoutSec 5
  for($i=0;$i -lt 40 -and (Read-LiveService $ws);$i++){Start-Sleep -Milliseconds 100}
  if(Read-LiveService $ws){throw 'The service has not confirmed shutdown; no update was started.'}
  $live=$null
 }
 if($StopOnly){Write-MangaStatus '停止を確認しました / Service stopped';return}
 if($live){
  Write-MangaStatus '起動済みのアプリを利用します / Reusing the running app'
  Sync-MangaClientSkill (Join-Path (Join-Path $root 'versions') ('v'+$live.appVersion)) $root ''
  if($Stdio){$node=Get-NodeExecutable $root;$version=Join-Path (Join-Path $root 'versions') ('v'+$live.appVersion);$null=Read-VerifiedInstall $version -MetadataOnly;& $node (Join-Path $version 'mcp/src/http-stdio-adapter.mjs') --workspace $ws;return}
  if(-not ($NoOpen -or $InstallOnly)){Open-MangaManualPage $live};Write-MangaStatus '起動完了 / Ready';return
 }
 $mutexName='Local\SuperFURU-Manga-Install-'+([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))).Replace('-',''))
 $mutex=New-Object Threading.Mutex($false,$mutexName);$held=$false
 try{
  Write-MangaStatus '起動・更新の準備中。別の起動処理があれば待ちます / Preparing startup; waiting for another launcher if necessary'
  try{$held=$mutex.WaitOne(30000)}catch [Threading.AbandonedMutexException]{$held=$true}
  if(-not $held){throw 'Another launcher is preparing this installation.'}
  # A concurrent launcher may have started the service while this caller waited.
  # Recheck under the installer lock before querying/downloading a newer release.
  $live=Read-LiveService $ws
  if($live){
   Write-MangaStatus '起動済みのアプリを利用します / Reusing the running app'
   Sync-MangaClientSkill (Join-Path (Join-Path $root 'versions') ('v'+$live.appVersion)) $root ''
   if($Stdio){$node=Get-NodeExecutable $root;$version=Join-Path (Join-Path $root 'versions') ('v'+$live.appVersion);$null=Read-VerifiedInstall $version -MetadataOnly;& $node (Join-Path $version 'mcp/src/http-stdio-adapter.mjs') --workspace $ws;return}
   if(-not ($NoOpen -or $InstallOnly)){Open-MangaManualPage $live};Write-MangaStatus '起動完了 / Ready';return
  }
  if($Stdio -and -not ($Update -or $InstallOnly)){
   Write-MangaStatus '導入済みのアプリを確認中 / Checking the installed app'
   $version=Find-VerifiedMangaInstall $root
   if(-not $version){throw 'Install the official app with Launch-Manga.cmd before using its MCP server.'}
   $node=Get-NodeExecutable $root
  }else{
   $node=Get-NodeExecutable $root
   $bundle=Get-CanonicalPath (Join-Path $PSScriptRoot '../../..')
   if(-not $Update -and (Test-Path -LiteralPath (Join-Path $bundle 'SHA256SUMS.json') -PathType Leaf) -and
      (Test-Path -LiteralPath (Join-Path $bundle 'start_app.bat') -PathType Leaf)){
    $version=Install-BundledRelease $root $node $bundle
   }else{
    try{$version=Install-OfficialRelease $root $node}catch{
     Write-MangaStatus '最新版を準備できませんでした。導入済みの版を確認します / Checking an installed version after update failure'
     $failure=$_
     $version=Find-VerifiedMangaInstall $root
     if(-not $version){throw $failure}
     [Console]::Error.WriteLine('Latest release could not be obtained; using a previously installed release.')
    }
   }
  }
  Initialize-MangaClip $version
  $launcherRoot=Join-Path $root 'launcher';New-Item -ItemType Directory -Path $launcherRoot -Force|Out-Null
  $verifiedSkill=Join-Path $version 'mcp/skills/manga-book-production'
  Sync-MangaLauncher $verifiedSkill $launcherRoot
  Sync-MangaClientSkill $version $root $node
  if(-not $NoShortcut){Set-OwnedShortcut (Join-Path $launcherRoot 'Launch-Manga.cmd')}
  if($InstallOnly){Write-MangaStatus 'インストール完了 / Installation complete';return}
  $live=Read-LiveService $ws
  if(-not $live){
   Write-MangaStatus 'アプリを起動中 / Starting the local app'
   $arguments=@(('"'+(Join-Path $version 'mcp/src/service.mjs')+'"'),'--workspace',('"'+$ws+'"'),'--port',[string]$Port,'--client-skill-checked')
   if($DownloadsDirectory){$arguments+=@('--downloads',('"'+(Get-CanonicalPath $DownloadsDirectory)+'"'))}
   $process=Start-Process -FilePath $node -ArgumentList $arguments -WindowStyle Hidden -RedirectStandardOutput (Join-Path $root 'service.stdout.log') -RedirectStandardError (Join-Path $root 'service.stderr.log') -PassThru
   # Opening the normal workspace also verifies the installed build before listening.
   $deadline=[DateTime]::UtcNow.AddMinutes(3)
   $reportAt=[DateTime]::UtcNow.AddSeconds(5)
   while([DateTime]::UtcNow -lt $deadline){
    $live=Read-LiveService $ws
    if($live -or ($process -is [Diagnostics.Process] -and $process.HasExited)){break}
    if([DateTime]::UtcNow -ge $reportAt){Write-MangaStatus 'アプリの応答を待っています / Waiting for the app to respond';$reportAt=[DateTime]::UtcNow.AddSeconds(5)}
    Start-Sleep -Milliseconds 250
   }
   if(-not $live){throw 'The local service did not become healthy. Inspect service.stderr.log; no generation was submitted.'}
  }
 }finally{if($held){$mutex.ReleaseMutex()};$mutex.Dispose()}
 if($Stdio){& $node (Join-Path $version 'mcp/src/http-stdio-adapter.mjs') --workspace $ws;return}
 if(-not $NoOpen){Open-MangaManualPage $live}
 Write-MangaStatus '起動完了 / Ready'
}
function Sync-MangaLauncher([string]$VerifiedSkill,[string]$LauncherRoot){
 $sourceBootstrap=Join-Path $VerifiedSkill 'bootstrap.ps1';$targetBootstrap=Join-Path $LauncherRoot 'bootstrap.ps1'
 Assert-PlainPath $sourceBootstrap;Assert-PlainPath $targetBootstrap
 $incoming=0;$existing=0
 $pattern='(?m)^\$script:LauncherRevision=(\d+)\s*$'
 if((Get-Content -LiteralPath $sourceBootstrap -Raw -Encoding UTF8) -match $pattern){$incoming=[int]$Matches[1]}
 if((Test-Path -LiteralPath $targetBootstrap) -and (Get-Content -LiteralPath $targetBootstrap -Raw -Encoding UTF8) -match $pattern){$existing=[int]$Matches[1]}
 # A locally repaired launcher must not be downgraded by an older verified app.
 if($existing -gt $incoming){Write-MangaStatus '新しい起動ランチャーを保持します / Keeping the newer launcher';return}
 foreach($name in @('bootstrap.ps1','Launch-Manga.cmd')){$source=Join-Path $VerifiedSkill $name;$target=Join-Path $LauncherRoot $name;Assert-PlainPath $source;Assert-PlainPath $target;if((Get-CanonicalPath $source) -ne (Get-CanonicalPath $target)){Copy-Item -LiteralPath $source -Destination $target -Force}}
}
if(-not $LibraryOnly){
 try{Start-MangaLauncher}catch{
  Write-MangaStatus ('起動できませんでした / Startup failed: '+$_.Exception.Message)
  if(-not $Stdio -and -not $NoOpen -and -not $InstallOnly -and -not $StopOnly -and -not [Console]::IsInputRedirected){
   [Console]::Error.WriteLine('この内容を確認してください。Enterキーで閉じます / Press Enter to close.')
   $null=[Console]::ReadLine()
  }
  exit 1
 }
}
