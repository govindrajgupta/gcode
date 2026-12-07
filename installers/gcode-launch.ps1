$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$installMode = $args.Count -eq 1 -and $args[0] -eq '--install'
$localData = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME 'AppData\Local' }
$root = Join-Path $localData 'Gcode'
$versions = Join-Path $root 'versions'
$bin = Join-Path $root 'bin'
$repositoryFile = Join-Path $root 'repository'
$repository = if ($env:GCODE_RELEASE_REPO) { $env:GCODE_RELEASE_REPO } elseif (Test-Path -LiteralPath $repositoryFile) { Get-Content -LiteralPath $repositoryFile -TotalCount 1 } else { 'govindrajgupta/gcode' }
if ($repository -eq 'anomalyco/opencode' -or $repository -cnotmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
  throw 'GCODE_RELEASE_REPO must name a Gcode owner/repository, never anomalyco/opencode.'
}
if ($env:GCODE_RELEASE_REPO -and (Test-Path -LiteralPath $repositoryFile)) {
  if ((Get-Content -LiteralPath $repositoryFile -TotalCount 1) -ne $repository) {
    throw 'This installation belongs to another release repository. Re-run the installer.'
  }
}
New-Item -ItemType Directory -Force -Path $versions | Out-Null
$architecture = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$assetName = if ($architecture -eq 'x64') { 'gcode-windows-x64.exe' } elseif ($architecture -eq 'arm64') { 'gcode-windows-arm64.exe' } else { throw "No Gcode release asset for Windows $architecture." }

function Assert-InstallPath {
  param([string]$Path)
  $base = [IO.Path]::GetFullPath($root).TrimEnd([char[]]@('\', '/'))
  $full = [IO.Path]::GetFullPath($Path)
  if (-not $full.StartsWith("$base\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to change a directory outside $base."
  }
  $cursor = $full
  while ($cursor.StartsWith("$base\", [StringComparison]::OrdinalIgnoreCase) -or $cursor -eq $base) {
    if (Test-Path -LiteralPath $cursor) {
      $item = Get-Item -LiteralPath $cursor -Force
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Refusing to change a reparse-point directory: $cursor"
      }
    }
    $cursor = [IO.Path]::GetDirectoryName($cursor)
  }
  return $full
}

function Remove-InstallTree {
  param([string]$Path)
  $safe = Assert-InstallPath $Path
  if (Test-Path -LiteralPath $safe) { Remove-Item -LiteralPath $safe -Recurse -Force }
}

function Get-Release {
  param([string]$Name)
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Name/releases/latest" -Headers @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'Gcode-Installer' } -TimeoutSec 6
  if ([string]$release.tag_name -cnotmatch '^gcode-v[0-9]+[A-Za-z0-9._+-]*$') { throw 'The latest release is not a Gcode release.' }
  return $release
}

function Get-VerifiedAsset {
  param($Release, [string]$Name, [string]$Destination, [string]$OwnerRepository)
  $item = @($Release.assets | Where-Object { $_.name -eq $Name } | Select-Object -First 1)
  if ($item.Count -ne 1 -or [string]$item[0].digest -cnotmatch '^sha256:([0-9a-fA-F]{64})$') {
    throw "The release asset $Name has no SHA-256 digest."
  }
  $expected = ([string]$item[0].digest).Substring(7).ToLowerInvariant()
  $uri = "https://github.com/$OwnerRepository/releases/download/$($Release.tag_name)/$Name"
  Invoke-WebRequest -Uri $uri -OutFile $Destination -Headers @{ 'User-Agent' = 'Gcode-Installer' } -UseBasicParsing -TimeoutSec 300 | Out-Null
  if ((Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
    Remove-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
    throw "SHA-256 verification failed for $Name."
  }
}

function Test-Binary {
  param([string]$Path)
  try { & $Path --version *> $null; return $LASTEXITCODE -eq 0 } catch { return $false }
}

function Get-Bun {
  $toolDirectory = Join-Path $root 'tools\bun-v1.4.4'
  $executable = Join-Path $toolDirectory 'bun.exe'
  if (Test-Path -LiteralPath $executable) { return $executable }
  $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/oven-sh/bun/releases/tags/bun-v1.4.4' -Headers @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'Gcode-Installer' } -TimeoutSec 15
  $name = if ($architecture -eq 'arm64') { 'bun-windows-aarch64.zip' } else { 'bun-windows-x64-baseline.zip' }
  $stage = Join-Path $root ('stage-bun-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $stage | Out-Null
  try {
    $archive = Join-Path $stage $name
    Get-VerifiedAsset -Release $release -Name $name -Destination $archive -OwnerRepository 'oven-sh/bun'
    Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $stage 'unpacked') -Force
    $found = Get-ChildItem -LiteralPath (Join-Path $stage 'unpacked') -Recurse -Filter bun.exe -File | Select-Object -First 1
    if (-not $found) { throw 'The official Bun archive contains no bun.exe.' }
    if ((Get-AuthenticodeSignature -LiteralPath $found.FullName).Status -ne 'Valid') { throw 'The official Bun executable has no valid Windows signature.' }
    New-Item -ItemType Directory -Force -Path $toolDirectory | Out-Null
    Copy-Item -LiteralPath $found.FullName -Destination $executable -Force
    return $executable
  } finally { Remove-InstallTree $stage }
}

function Install-Source {
  param($Release)
  $versionDirectory = Join-Path $versions ([string]$Release.tag_name)
  $source = Join-Path $versionDirectory 'source'
  if (Test-Path -LiteralPath (Join-Path $source '.gcode-ready')) { return $source }
  $bun = Get-Bun
  $stage = Join-Path $root ('stage-source-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $stage | Out-Null
  try {
    $archive = Join-Path $stage 'gcode-source.zip'
    Get-VerifiedAsset -Release $Release -Name 'gcode-source.zip' -Destination $archive -OwnerRepository $repository
    $unpacked = Join-Path $stage 'source'
    Expand-Archive -LiteralPath $archive -DestinationPath $unpacked -Force
    if (-not (Test-Path -LiteralPath (Join-Path $unpacked 'bun.lock')) -or -not (Test-Path -LiteralPath (Join-Path $unpacked 'packages\cli\src\index.ts'))) {
      throw 'The verified Gcode source archive is incomplete.'
    }
    New-Item -ItemType Directory -Force -Path $versionDirectory | Out-Null
    Remove-InstallTree $source
    $safeUnpacked = Assert-InstallPath $unpacked
    $safeSource = Assert-InstallPath $source
    Move-Item -LiteralPath $safeUnpacked -Destination $safeSource
    try {
      # Bun workspace links must be created at their permanent path. Moving the
      # installed tree afterward leaves links pointing back into the staging dir.
      Push-Location $source
      try { & $bun install --frozen-lockfile; if ($LASTEXITCODE -ne 0) { throw 'Bun could not install the pinned Gcode dependencies.' } }
      finally { Pop-Location }
      Set-Content -LiteralPath (Join-Path $source '.gcode-ready') -Value 'ready' -NoNewline
      return $source
    } catch {
      Remove-InstallTree $source
      throw
    }
  } finally { Remove-InstallTree $stage }
}

function Update-Gcode {
  param($Release)
  $tag = [string]$Release.tag_name
  $directory = Join-Path $versions $tag
  $binary = Join-Path $directory 'gcode.exe'
  if (-not (Test-Path -LiteralPath $binary)) {
    $stage = Join-Path $root ('stage-binary-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    try {
      $download = Join-Path $stage 'gcode.exe'
      Get-VerifiedAsset -Release $Release -Name $assetName -Destination $download -OwnerRepository $repository
      New-Item -ItemType Directory -Force -Path $directory | Out-Null
      Move-Item -LiteralPath $download -Destination $binary -Force
    } finally { Remove-InstallTree $stage }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $directory 'binary-ok')) -and -not (Test-Path -LiteralPath (Join-Path $directory 'source\.gcode-ready'))) {
    if (Test-Binary $binary) { Set-Content -LiteralPath (Join-Path $directory 'binary-ok') -Value 'ready' -NoNewline }
    else { Install-Source $Release | Out-Null }
  }
  $temporary = Join-Path $root ('current-' + [guid]::NewGuid().ToString('N'))
  Set-Content -LiteralPath $temporary -Value $tag -NoNewline
  Move-Item -LiteralPath $temporary -Destination (Join-Path $root 'current') -Force
  return $tag
}

function Current-Tag {
  $file = Join-Path $root 'current'
  if (-not (Test-Path -LiteralPath $file)) { return $null }
  $tag = Get-Content -LiteralPath $file -TotalCount 1
  if ($tag -cnotmatch '^gcode-v[0-9]+[A-Za-z0-9._+-]*$') { return $null }
  $directory = Join-Path $versions $tag
  if ((Test-Path -LiteralPath (Join-Path $directory 'gcode.exe')) -or (Test-Path -LiteralPath (Join-Path $directory 'source\.gcode-ready'))) { return $tag }
  return $null
}

$latest = $null
try { $latest = Get-Release $repository } catch { if ($installMode) { throw } }
if ($latest) { try { Update-Gcode $latest | Out-Null } catch { if ($installMode) { throw } } }
$selected = Current-Tag
if (-not $selected) { throw 'No verified Gcode version is installed. Re-run the installer while online.' }

if ($installMode) {
  New-Item -ItemType Directory -Force -Path $bin | Out-Null
  $wrapper = Join-Path $bin 'gcode.cmd'
  $wrapperContent = '@echo off' + "`r`n" + 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\Gcode\gcode-launch.ps1" %*' + "`r`n" + 'exit /b %errorlevel%' + "`r`n"
  Set-Content -LiteralPath $wrapper -Value $wrapperContent -Encoding Ascii -NoNewline
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (@($userPath -split ';') -notcontains $bin) { [Environment]::SetEnvironmentVariable('Path', ((@($userPath, $bin) | Where-Object { $_ }) -join ';'), 'User') }
  if (@($env:Path -split ';') -notcontains $bin) { $env:Path = "$bin;$env:Path" }
  Write-Host "Gcode installed in $root"
  Write-Host 'Open a new terminal, then run: gcode'
  exit 0
}

$directory = Join-Path $versions $selected
$binary = Join-Path $directory 'gcode.exe'
$binaryReady = Join-Path $directory 'binary-ok'
if (Test-Path -LiteralPath $binaryReady) {
  try { & $binary @args; exit $LASTEXITCODE }
  catch { Remove-Item -LiteralPath $binaryReady -Force -ErrorAction SilentlyContinue }
}
$source = Join-Path $directory 'source'
if (-not (Test-Path -LiteralPath (Join-Path $source '.gcode-ready'))) {
  if (-not $latest -or [string]$latest.tag_name -ne $selected) {
    try { $latest = Get-Release $repository }
    catch { throw 'The Gcode binary is blocked, and the source fallback is not installed. Connect and re-run the installer.' }
  }
  Install-Source $latest | Out-Null
}
$bun = Get-Bun
$entry = Join-Path $source 'packages\cli\src\index.ts'
$preload = Join-Path $source 'packages\cli\node_modules\@opentui\solid\scripts\preload.js'
if (-not (Test-Path -LiteralPath $preload)) { throw 'The installed Gcode source is missing the terminal preload.' }
$env:GCODE_RELEASE_VERSION = $selected.Substring(7)
# The package bunfig only applies when Bun starts inside packages/cli. An explicit
# preload keeps the caller's project directory as the working directory.
& $bun --preload=$preload $entry @args
exit $LASTEXITCODE
