import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,writeFile,rm,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';

test('Windows bootstrap safely extracts and rejects traversal and modified verified files',{skip:process.platform!=='win32'},()=>{
 const result=spawnSync('powershell.exe',['-NoProfile','-File',fileURLToPath(new URL('./bootstrap-fixtures.ps1',import.meta.url)),'-TestRoot',process.env.MANGA_MCP_TEST_ROOT||tmpdir()],{encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(result.status,0,result.stderr||result.stdout);
 assert.match(result.stdout,/BOOTSTRAP_FIXTURES_VERIFIED/);
});

test('Desktop permits known cloud directories and shortcut leaves while preserving optional failures',{skip:process.platform!=='win32'},async()=>{
 const base=join(process.env.LOCALAPPDATA,'SuperFURU-Manga');await mkdir(base,{recursive:true});
 const root=await mkdtemp(join(base,'bootstrap-reparse-test-'));
 try{
  await mkdir(join(root,'target'));await writeFile(join(root,'plain.txt'),'fixture');
  let nativeSymlink=true;
  try{await symlink(join(root,'plain.txt'),join(root,'symlink.txt'),'file');}catch(error){if(error.code!=='EPERM')throw error;nativeSymlink=false;}
  if(!nativeSymlink)console.log('NATIVE_SYMLINK_UNAVAILABLE: Windows denied fixture creation (EPERM); tag rejection is still checked.');
  const script=join(root,'verify.ps1');
  await writeFile(script,`
param([string]$Bootstrap,[string]$Root)
$ErrorActionPreference='Stop'
. $Bootstrap -LibraryOnly
function Require-Rejection([scriptblock]$Action){$rejected=$false;try{& $Action}catch{$rejected=$true};if(-not $rejected){throw 'Unsafe reparse path accepted'}}
foreach($tag in @('9000001A','9000601A','9000F01A')){if(-not(Test-MangaCloudTag ([Convert]::ToUInt32($tag,16)))){throw 'Known cloud tag rejected'}}
foreach($tag in @('A0000003','A000000C','9000002A','9001001A')){if(Test-MangaCloudTag ([Convert]::ToUInt32($tag,16))){throw 'Unknown/link tag accepted'}}
$desktop=[Environment]::GetFolderPath('Desktop')
if($desktop -and (Test-Path -LiteralPath $desktop)){
 $item=Get-Item -LiteralPath $desktop -Force
 if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){
  $tag=Get-MangaReparseTag $desktop;Write-Output ('ACTUAL_DESKTOP_TAG=0x'+$tag.ToString('x8'))
  if(Test-MangaCloudTag $tag){Assert-PlainPath $desktop -AllowCloudDirectories;Require-Rejection {Assert-PlainPath $desktop}}
 }
 # Inspect metadata only; do not open, alter or name existing Desktop shortcuts.
 foreach($entry in (Get-ChildItem -LiteralPath $desktop -File -Filter '*.lnk' -Force)){
  if(($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -and (Test-MangaCloudTag (Get-MangaReparseTag $entry.FullName))){
   Assert-PlainPath $entry.FullName -AllowCloudDirectories -AllowCloudShortcutLeaf
   Require-Rejection {Assert-PlainPath $entry.FullName -AllowCloudDirectories}
   Require-Rejection {Assert-PlainPath $entry.FullName -AllowCloudShortcutLeaf}
   Write-Output 'ACTUAL_CLOUD_SHORTCUT_LEAF_METADATA_VERIFIED';break
  }
 }
}
$junction=Join-Path $Root 'junction';New-Item -ItemType Junction -Path $junction -Target (Join-Path $Root 'target')|Out-Null
if((Get-MangaReparseTag $junction) -ne [Convert]::ToUInt32('A0000003',16)){throw 'Expected actual junction tag'}
$symlink=Join-Path $Root 'symlink.txt'
if(Test-Path -LiteralPath $symlink){
 if((Get-MangaReparseTag $symlink) -ne [Convert]::ToUInt32('A000000C',16)){throw 'Expected actual symlink tag'}
 Require-Rejection {Assert-PlainPath $symlink -AllowCloudDirectories}
}
Require-Rejection {Assert-PlainPath $junction -AllowCloudDirectories}
$script:FixtureDesktop=Join-Path $Root 'Desktop';New-Item -ItemType Directory -Path $script:FixtureDesktop|Out-Null
function Get-MangaDesktopDirectory {$script:FixtureDesktop}
$launcher=Join-Path $Root 'Launch.cmd';[IO.File]::WriteAllText($launcher,'@echo off')
Set-OwnedShortcut $launcher;Set-OwnedShortcut $launcher
$shortcut=Join-Path $script:FixtureDesktop 'Super FURU Manga MCP.lnk'
if(@(Get-ChildItem -LiteralPath $script:FixtureDesktop).Count -ne 1){throw 'Shortcut duplicated or absent'}
$shell=New-Object -ComObject WScript.Shell;$link=$shell.CreateShortcut($shortcut)
$link.Description='User owned';$link.Save();$hash=(Get-FileHash -LiteralPath $shortcut -Algorithm SHA256).Hash
Set-OwnedShortcut (Join-Path $Root 'other.cmd')
if((Get-FileHash -LiteralPath $shortcut -Algorithm SHA256).Hash -ne $hash){throw 'User shortcut changed'}
foreach($unavailable in @('',(Join-Path $Root 'missing'),$junction)){$script:FixtureDesktop=$unavailable;Set-OwnedShortcut $launcher}
if(Test-Path -LiteralPath (Join-Path $Root 'target/Super FURU Manga MCP.lnk')){throw 'Shortcut followed junction'}
Write-Output 'BOOTSTRAP_REPARSE_VERIFIED cloud-readonly/link-rejection/ownership/duplicate/optional-failure-continued'
`,'utf8');
  const env={...process.env};delete env.PSModulePath;
  const result=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',script,'-Bootstrap',fileURLToPath(new URL('../skills/manga-book-production/bootstrap.ps1',import.meta.url)),'-Root',root],{encoding:'utf8',env,windowsHide:true,timeout:30000});
  assert.equal(result.status,0,result.stderr||result.stdout);
  assert.match(result.stdout,/BOOTSTRAP_REPARSE_VERIFIED/);
  assert.match(result.stderr,/Desktop is unavailable/);
  assert.match(result.stderr,/Desktop shortcut was not created/);
  console.log(result.stdout.trim());
 }finally{await rm(root,{recursive:true,force:true});}
});

test('Windows launcher lifecycle preserves installed versions and active sessions',{skip:process.platform!=='win32'},()=>{
 const result=spawnSync('powershell.exe',['-NoProfile','-File',fileURLToPath(new URL('./bootstrap-lifecycle-fixtures.ps1',import.meta.url)),'-TestRoot',process.env.MANGA_MCP_TEST_ROOT||tmpdir()],{encoding:'utf8',windowsHide:true,timeout:300000});
 assert.ifError(result.error);
 assert.equal(result.status,0,result.stderr||result.stdout);
 assert.match(result.stdout,/BOOTSTRAP_LIFECYCLE_VERIFIED/);
});

test('Windows manual launcher gets a ticket only for a verified local browser launch',{skip:process.platform!=='win32',timeout:60000},async()=>{
 const root=await mkdtemp(join(process.env.MANGA_MCP_TEST_ROOT||tmpdir(),'bootstrap-manual-page-'));
 const script=join(root,'manual-page-fixture.ps1');
 const serviceToken='B'.repeat(42)+'Q';
 const ticket='T'.repeat(42)+'A';
 const health={workspace:root,pid:21,appVersion:'8.0.0',instanceId:'manual-fixture'};
 const pending=[];
 const unexpected=[];
 let scenario;
 const server=createServer((request,response)=>{
  if(request.url==='/health')scenario=pending.shift();
  (scenario?.requests||unexpected).push({path:request.url,method:request.method,authorized:request.headers.authorization==='Bearer '+serviceToken});
  if(request.url==='/health'){
   response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(health));
  }else if(request.url==='/service/manual-page'&&scenario){
   if(scenario.offline){response.destroy();return;}
   response.writeHead(scenario.status||200,{'Content-Type':'application/json',...scenario.headers})
    .end(JSON.stringify(scenario.body));
  }else{
   response.writeHead(500).end();
  }
 });
 try{
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const plain=origin+'/nano-banana-pro/';
  const ticketUrl=plain+'#exportTicket='+ticket;
  const bootstrap=fileURLToPath(new URL('../skills/manga-book-production/bootstrap.ps1',import.meta.url));
  const config=join(root,'scenarios.json');
  await writeFile(join(root,'local-service.json'),JSON.stringify({...health,origin,contractVersion:1,token:serviceToken}));
  await writeFile(script,`
param([string]$Bootstrap,[string]$Root,[string]$Config)
. $Bootstrap -LibraryOnly
$script:Workspace=$Root
$script:InstallRoot=$Root
function Sync-MangaClientSkill {}
function Start-Process {
 param([string]$FilePath)
 if(!$script:Scenario.expectedUrl -or $FilePath -cne $script:Scenario.expectedUrl){throw 'Unexpected navigation target'}
 $script:Opened++
 if($script:Scenario.openError){throw ('Fixture could not open '+$FilePath)}
}
foreach($item in (Get-Content -LiteralPath $Config -Raw|ConvertFrom-Json)){
 $script:Scenario=$item
 $script:NoOpen=$item.noOpen
 $script:InstallOnly=$item.installOnly
 $script:Opened=0
 $failed=$false
 try{
  if($item.invalidOrigin){
   Open-MangaManualPage @{origin='http://127.0.0.1:1?invalid';token=$env:MANGA_FIXTURE_BEARER}
  }else{
   Start-MangaLauncher
  }
 }catch{
  # Check the complete error record too, which can be logged by caller scripts.
  $errorText=($_|Out-String)
  if($errorText.Contains($env:MANGA_FIXTURE_BEARER) -or $errorText.Contains('#exportTicket=')){throw ('Fixture credential exposed in a launcher error: '+$item.name)}
  $failed=$true
 }
 if($failed -ne $item.fail){throw ('Unexpected launcher outcome: '+$item.name)}
 $expectedOpens=if($item.expectedUrl){1}else{0}
 if($script:Opened -ne $expectedOpens){throw ('Unexpected browser launch count: '+$item.name)}
}
Write-Output 'MANUAL_LAUNCH_FIXTURE_VERIFIED'
`,'utf8');
  const cases=[
   {name:'current service',body:{url:ticketUrl},open:ticketUrl},
   {name:'legacy missing route',status:404,body:{},open:plain},
   {name:'legacy unsupported POST',status:405,body:{},open:plain},
   {name:'NoOpen',noOpen:true,body:{url:ticketUrl}},
   {name:'InstallOnly',installOnly:true,body:{url:ticketUrl}},
   {name:'foreign origin',body:{url:'http://example.invalid/nano-banana-pro/#exportTicket='+ticket},fail:true},
   {name:'query',body:{url:plain+'?download=1#exportTicket='+ticket},fail:true},
   {name:'userinfo',body:{url:ticketUrl.replace('http://','http://fixture@')},fail:true},
   {name:'path',body:{url:ticketUrl.replace('/nano-banana-pro/','/')},fail:true},
   {name:'wrong fragment',body:{url:ticketUrl.replace('exportTicket','ExportTicket')},fail:true},
   {name:'wrong type',body:{url:[ticketUrl]},fail:true},
   {name:'invalid ticket',body:{url:ticketUrl+'.'},fail:true},
   {name:'bearing the service token',body:{url:plain+'#exportTicket='+serviceToken},fail:true},
   {name:'missing URL',body:{},fail:true},
   {name:'redirect',status:307,headers:{Location:origin+'/redirect-receiver'},body:{},fail:true},
   {name:'unauthorized',status:401,body:{url:ticketUrl},fail:true},
   {name:'offline',offline:true,fail:true},
   {name:'unverified service origin',invalidOrigin:true,fail:true},
   {name:'open failure redacts the ticket',body:{url:ticketUrl},open:ticketUrl,openError:true,fail:true},
  ];
  for(const item of cases){
   item.requests=[];
   if(!item.invalidOrigin)pending.push(item);
  }
  await writeFile(config,JSON.stringify(cases.map(item=>({
   name:item.name,expectedUrl:item.open||null,noOpen:Boolean(item.noOpen),installOnly:Boolean(item.installOnly),
   openError:Boolean(item.openError),fail:Boolean(item.fail),invalidOrigin:Boolean(item.invalidOrigin),
  }))));
  const env={...process.env,MANGA_FIXTURE_BEARER:serviceToken};
  delete env.PSModulePath;
  const {stdout,stderr}=await promisify(execFile)('powershell.exe',
   ['-NoProfile','-ExecutionPolicy','Bypass','-File',script,'-Bootstrap',bootstrap,'-Root',root,'-Config',config],
   {encoding:'utf8',env,windowsHide:true,timeout:30000});
  assert.equal(stdout.trim(),'MANUAL_LAUNCH_FIXTURE_VERIFIED');
  assert.ok(!stderr.includes(serviceToken)&&!stderr.includes(ticket));
  assert.deepEqual(unexpected,[]);
  for(const item of cases){
   const expected=item.invalidOrigin?[]:[{path:'/health',method:'GET',authorized:true}];
   if(!item.noOpen&&!item.installOnly&&!item.invalidOrigin)expected.push({path:'/service/manual-page',method:'POST',authorized:true});
   assert.deepEqual(item.requests,expected,item.name);
  }
 }finally{
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 }
});
