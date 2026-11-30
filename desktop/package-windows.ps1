param(
  [Parameter(Mandatory)][string] $ElectronDirectory,
  [Parameter(Mandatory)][string] $NodeDirectory,
  [Parameter(Mandatory)][string] $StagingDirectory,
  [Parameter(Mandatory)][string] $Installer,
  [Parameter(Mandatory)][string] $MakeNsis
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$stage = [System.IO.Path]::GetFullPath($StagingDirectory)
if (Test-Path -LiteralPath $stage) { throw 'Choose a new staging directory.' }
$node = Join-Path (Resolve-Path -LiteralPath $NodeDirectory) 'node.exe'
$electron = (Resolve-Path -LiteralPath $ElectronDirectory).Path
$nsis = (Resolve-Path -LiteralPath $MakeNsis).Path
$output = [System.IO.Path]::GetFullPath($Installer)

Push-Location $repo
try {
  & $node node_modules/vite/bin/vite.js build
  if ($LASTEXITCODE) { throw 'Scout frontend build failed.' }
} finally { Pop-Location }

New-Item -Path $stage -ItemType Directory | Out-Null
Get-ChildItem -LiteralPath $electron | Copy-Item -Destination $stage -Recurse
Rename-Item -LiteralPath (Join-Path $stage 'electron.exe') -NewName 'LOCALFIT Scout.exe'
$engine = Join-Path $stage 'resources/engine'
$app = Join-Path $stage 'resources/app'
New-Item -Path $engine,$app -ItemType Directory -Force | Out-Null
foreach ($file in @('main.cjs', 'package.json', 'settings.html', 'settings.js', 'settings-preload.cjs')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $app
}
Copy-Item -LiteralPath (Join-Path $repo 'dist') -Destination $engine -Recurse
Push-Location $repo
try {
  & $node node_modules/esbuild/bin/esbuild --bundle --platform=node --format=esm --packages=external '--define:process.env.NODE_ENV="production"' "--metafile=$stage/engine-build.json" "--outfile=$engine/scout-engine.mjs" server.ts
  if ($LASTEXITCODE) { throw 'Scout engine build failed.' }
  & $node (Join-Path $PSScriptRoot 'copy-engine-dependencies.cjs') "$stage/engine-build.json" $engine
  if ($LASTEXITCODE) { throw 'Could not copy Scout dependencies.' }
  Remove-Item -LiteralPath "$stage/engine-build.json"
} finally { Pop-Location }
Copy-Item -LiteralPath $node -Destination (Join-Path $stage 'resources/node.exe')
Copy-Item -LiteralPath (Join-Path $NodeDirectory 'LICENSE') -Destination (Join-Path $stage 'resources/NODE-LICENSE')
$drive = 'Z','Y','X','W','V','U','T','S' | Where-Object { -not (Get-PSDrive -Name $_ -ErrorAction SilentlyContinue) } | Select-Object -First 1
if (-not $drive) { throw 'No temporary drive letter is available for packaging.' }
$driveRoot = "$($drive):"
subst.exe $driveRoot $stage
if ($LASTEXITCODE) { throw 'Could not map a short path for NSIS.' }
try {
  & $nsis /V2 /INPUTCHARSET UTF8 "/DSTAGING=$driveRoot\." "/DOUTPUT=$output" (Join-Path $PSScriptRoot 'installer.nsi')
  if ($LASTEXITCODE) { throw 'Windows installer build failed.' }
} finally { subst.exe $driveRoot /D }
