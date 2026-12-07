#!/bin/sh
set -eu

repo=${GCODE_RELEASE_REPO:-govindrajgupta/gcode}
case "$repo" in
  anomalyco/opencode) echo 'Gcode installer refuses the upstream OpenCode repository.' >&2; exit 1 ;;
esac
if ! printf '%s\n' "$repo" | grep -Eq '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'; then
  echo 'GCODE_RELEASE_REPO must be owner/repository.' >&2
  exit 1
fi

root="${HOME:?HOME is required}/.local/share/gcode"
mkdir -p "$root"
if [ -f "$root/repository" ] && [ "$(sed -n '1p' "$root/repository")" != "$repo" ]; then
  echo 'This installation belongs to another release repository. Remove it before changing repositories.' >&2
  exit 1
fi
metadata=$(mktemp "$root/.release.XXXXXX")
stage=$(mktemp "$root/.launcher.XXXXXX")
trap 'rm -f "$metadata" "$stage"' 0 HUP INT TERM

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error --connect-timeout 5 --max-time 300 \
      -H 'Accept: application/vnd.github+json' -H 'User-Agent: Gcode-Installer' \
      "$1" -o "$2"
    return
  fi
  if command -v wget >/dev/null 2>&1; then
    wget -q --timeout=300 -O "$2" "$1"
    return
  fi
  echo 'Install curl or wget to download Gcode.' >&2
  return 1
}

fetch "https://api.github.com/repos/$repo/releases/latest" "$metadata"
tag=$(sed -n 's/^[[:space:]]*"tag_name": "\([^"]*\)".*/\1/p' "$metadata" | sed -n '1p')
if ! printf '%s\n' "$tag" | grep -Eq '^gcode-v[0-9]+[A-Za-z0-9._+-]*$'; then
  echo 'The latest release is not a Gcode release.' >&2
  exit 1
fi
digest=$(awk '
  /"name": "/ {
    name = $0
    sub(/.*"name": "/, "", name)
    sub(/".*/, "", name)
  }
  /"digest": "/ && name == "gcode-launch.sh" {
    digest = $0
    sub(/.*"digest": "/, "", digest)
    sub(/".*/, "", digest)
    print digest
    exit
  }
' "$metadata" | tr 'A-F' 'a-f')
if ! printf '%s\n' "$digest" | grep -Eq '^sha256:[0-9a-fA-F]{64}$'; then
  echo 'The Gcode launcher has no SHA-256 release digest.' >&2
  exit 1
fi
fetch "https://github.com/$repo/releases/download/$tag/gcode-launch.sh" "$stage"
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$stage" | awk '{print $1}')
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$stage" | awk '{print $1}')
elif command -v openssl >/dev/null 2>&1; then
  actual=$(openssl dgst -sha256 "$stage" | awk '{print $NF}')
else
  echo 'A SHA-256 tool (sha256sum, shasum, or openssl) is required.' >&2
  exit 1
fi
if [ "$actual" != "${digest#sha256:}" ]; then
  echo 'Gcode launcher SHA-256 verification failed.' >&2
  exit 1
fi
chmod 755 "$stage"
mv -f "$stage" "$root/gcode-launch.sh"
printf '%s\n' "$repo" > "$root/repository"
trap - 0 HUP INT TERM
exec sh "$root/gcode-launch.sh" --install
