# Gcode one-command installers

These installers use only system PowerShell on Windows or a POSIX shell plus an HTTPS downloader and SHA-256 tool on Linux/macOS. Bun and Node are not prerequisites. Gcode release assets are fetched from `govindrajgupta/gcode`; each download must match the `sha256:` digest in the GitHub release API.

## Install

PowerShell:

```powershell
irm https://raw.githubusercontent.com/govindrajgupta/gcode/main/installers/install.ps1 | iex
```

Windows Command Prompt:

```cmd
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/govindrajgupta/gcode/main/installers/install.ps1 | iex"
```

Linux or macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/govindrajgupta/gcode/main/installers/install.sh | sh
```

If only `wget` is available, replace the start of the POSIX command with `wget -qO- URL | sh` using the same raw URL. Open a new terminal after installation to pick up the per-user PATH change.

The optional `GCODE_RELEASE_REPO=owner/repository` environment variable selects a different Gcode release repository. The installer stores this choice for future updates. It rejects `anomalyco/opencode` and releases without `gcode-v*` tags, so auto-update cannot switch to upstream OpenCode releases.

## What the launcher does

The stable `gcode` command checks the selected repository's latest GitHub release each launch. It downloads the asset for the current OS, CPU, and Linux libc, verifies GitHub's release-asset SHA-256 digest, and installs it under a versioned directory before changing the `current` pointer. If GitHub is unreachable or verification fails, it starts the last installed version.

On Windows, Application Control may block an unsigned standalone `gcode.exe`. The launcher then downloads the release's verified `gcode-source.zip` and the official Bun 1.4.4 release asset, verifies Bun's SHA-256 digest and Windows Authenticode signature, runs `bun install --frozen-lockfile`, and invokes Gcode from source. This fallback is installed once per Gcode version; it remains available offline after installation. The Bun executable stays inside Gcode's per-user directory and is never added to PATH. Native helper binaries used by source mode may still be subject to local Application Control policy.

Per-user locations:

| Platform | Launcher command | Versions |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\Gcode\bin\gcode.cmd` | `%LOCALAPPDATA%\Gcode\versions` |
| Linux/macOS | `~/.local/bin/gcode` | `~/.local/share/gcode/versions` |

## Publishing a release

Push a `gcode-vX.Y.Z` tag to `govindrajgupta/gcode`. `.github/workflows/gcode-release.yml` builds the standalone targets, stores launchers and a source archive as assets, and creates a GitHub release. It is guarded to run only in that repository. Do not publish a release until the tagged commit and bundled dependencies are reviewed. GitHub must expose `digest: sha256:<64 hex characters>` for every asset; the installers reject assets without it. This workspace has not published or tagged a release.
