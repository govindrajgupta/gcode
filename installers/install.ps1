$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$repository = if ($env:GCODE_RELEASE_REPO) { $env:GCODE_RELEASE_REPO } else { 'govindrajgupta/gcode' }
if ($repository -eq 'anomalyco/opencode' -or $repository -cnotmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
  throw 'GCODE_RELEASE_REPO must name a Gcode owner/repository, never anomalyco/opencode.'
}
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/releases/latest" -Headers @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'Gcode-Installer' } -TimeoutSec 15
$tag = [string]$release.tag_name
if ($tag -cnotmatch '^gcode-v[0-9]+[A-Za-z0-9._+-]*$') { throw 'The latest release is not a Gcode release.' }
$asset = @($release.assets | Where-Object { $_.name -eq 'gcode-launch.ps1' } | Select-Object -First 1)
if ($asset.Count -ne 1 -or [string]$asset[0].digest -cnotmatch '^sha256:([0-9a-fA-F]{64})$') {
  throw 'The Gcode PowerShell launcher has no SHA-256 release digest.'
}
$expected = ([string]$asset[0].digest).Substring(7).ToLowerInvariant()
$localData = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME 'AppData\Local' }
$root = Join-Path $localData 'Gcode'
New-Item -ItemType Directory -Force -Path $root | Out-Null
$repositoryFile = Join-Path $root 'repository'
if ((Test-Path -LiteralPath $repositoryFile) -and (Get-Content -LiteralPath $repositoryFile -TotalCount 1) -ne $repository) {
  throw 'This installation belongs to another release repository. Remove it before changing repositories.'
}
$stage = Join-Path $root ('stage-launcher-' + [guid]::NewGuid().ToString('N') + '.ps1')
try {
  $uri = "https://github.com/$repository/releases/download/$tag/gcode-launch.ps1"
  Invoke-WebRequest -Uri $uri -OutFile $stage -Headers @{ 'User-Agent' = 'Gcode-Installer' } -UseBasicParsing -TimeoutSec 300 | Out-Null
  if ((Get-FileHash -LiteralPath $stage -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
    throw 'Gcode launcher SHA-256 verification failed.'
  }
  Move-Item -LiteralPath $stage -Destination (Join-Path $root 'gcode-launch.ps1') -Force
  Set-Content -LiteralPath $repositoryFile -Value $repository -NoNewline
} finally {
  Remove-Item -LiteralPath $stage -Force -ErrorAction SilentlyContinue
}
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'gcode-launch.ps1') --install
if ($LASTEXITCODE -ne 0) { throw 'The Gcode installation did not complete.' }
