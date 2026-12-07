#!/bin/sh
set -eu

home=${HOME:?HOME is required}
root="$home/.local/share/gcode"
bin="$home/.local/bin"
repo=${GCODE_RELEASE_REPO:-}
if [ -z "$repo" ] && [ -f "$root/repository" ]; then
  repo=$(sed -n '1p' "$root/repository")
fi
repo=${repo:-govindrajgupta/gcode}
case "$repo" in
  anomalyco/opencode) echo 'Gcode updater refuses the upstream OpenCode repository.' >&2; exit 1 ;;
esac
if ! printf '%s\n' "$repo" | grep -Eq '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'; then
  echo 'GCODE_RELEASE_REPO must be owner/repository.' >&2
  exit 1
fi

mkdir -p "$root/versions"

case "$(uname -s)" in
  Linux) platform=linux ;;
  Darwin) platform=darwin ;;
  *) echo 'Gcode supports Linux and macOS with this installer.' >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) architecture=x64 ;;
  arm64|aarch64) architecture=arm64 ;;
  *) echo 'This CPU architecture has no Gcode release asset.' >&2; exit 1 ;;
esac
suffix=
if [ "$platform" = linux ] && { ls /lib/ld-musl-*.so.1 >/dev/null 2>&1 || (ldd --version 2>&1 | grep -qi musl); }; then
  suffix=-musl
fi
asset="gcode-$platform-$architecture$suffix"

fetch() {
  url=$1
  file=$2
  timeout=$3
  if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error --connect-timeout 3 --max-time "$timeout" \
      -H 'Accept: application/vnd.github+json' -H 'User-Agent: Gcode-Installer' \
      "$url" -o "$file"
    return
  fi
  if command -v wget >/dev/null 2>&1; then
    wget -q --timeout="$timeout" -O "$file" "$url"
    return
  fi
  echo 'Install curl or wget to download Gcode.' >&2
  return 1
}

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
    return
  fi
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
    return
  fi
  if command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | awk '{print $NF}'
    return
  fi
  echo 'A SHA-256 tool (sha256sum, shasum, or openssl) is required.' >&2
  return 1
}

release_tag() {
  sed -n 's/^[[:space:]]*"tag_name": "\([^"]*\)".*/\1/p' "$1" | sed -n '1p'
}

asset_digest() {
  awk -v wanted="$2" '
    /"name": "/ {
      name = $0
      sub(/.*"name": "/, "", name)
      sub(/".*/, "", name)
    }
    /"digest": "/ && name == wanted {
      digest = $0
      sub(/.*"digest": "/, "", digest)
      sub(/".*/, "", digest)
      print digest
      exit
    }
  ' "$1"
}

valid_release() {
  printf '%s\n' "$1" | grep -Eq '^gcode-v[0-9]+[A-Za-z0-9._+-]*$'
}

install_latest() {
  metadata=$(mktemp "$root/.release.XXXXXX") || return 1
  if ! fetch "https://api.github.com/repos/$repo/releases/latest" "$metadata" 6 >/dev/null 2>&1; then
    rm -f "$metadata"
    return 1
  fi
  tag=$(release_tag "$metadata")
  digest=$(asset_digest "$metadata" "$asset" | tr 'A-F' 'a-f')
  rm -f "$metadata"
  if ! valid_release "$tag" || ! printf '%s\n' "$digest" | grep -Eq '^sha256:[0-9a-fA-F]{64}$'; then
    return 1
  fi
  destination="$root/versions/$tag/gcode"
  if [ ! -s "$destination" ]; then
    stage=$(mktemp -d "$root/.stage.XXXXXX") || return 1
    if ! fetch "https://github.com/$repo/releases/download/$tag/$asset" "$stage/gcode" 300; then
      rm -rf "$stage"
      return 1
    fi
    actual=$(hash_file "$stage/gcode") || { rm -rf "$stage"; return 1; }
    if [ "$actual" != "${digest#sha256:}" ]; then
      echo 'Gcode release SHA-256 verification failed.' >&2
      rm -rf "$stage"
      return 1
    fi
    chmod 755 "$stage/gcode"
    mkdir -p "$root/versions/$tag"
    mv -f "$stage/gcode" "$destination"
    rmdir "$stage"
  fi
  printf '%s\n' "$tag" > "$root/.current.$$"
  mv -f "$root/.current.$$" "$root/current"
  return 0
}

current_binary() {
  [ -f "$root/current" ] || return 1
  selected=$(sed -n '1p' "$root/current")
  valid_release "$selected" || return 1
  [ -s "$root/versions/$selected/gcode" ] || return 1
  printf '%s\n' "$root/versions/$selected/gcode"
}

add_path_line() {
  profile=$1
  line='export PATH="$HOME/.local/bin:$PATH"'
  if ! grep -Fqx "$line" "$profile" 2>/dev/null; then
    printf '\n%s\n' "$line" >> "$profile"
  fi
}

if [ "${1:-}" = '--install' ]; then
  if ! install_latest; then
    echo 'Could not install a verified Gcode release. Check the release repository and network.' >&2
    exit 1
  fi
  mkdir -p "$bin"
  cat > "$bin/gcode" <<'WRAPPER'
#!/bin/sh
exec sh "$HOME/.local/share/gcode/gcode-launch.sh" "$@"
WRAPPER
  chmod 755 "$bin/gcode"
  add_path_line "$home/.profile"
  case "${SHELL:-}" in
    */bash) add_path_line "$home/.bashrc" ;;
    */zsh) add_path_line "$home/.zprofile"; add_path_line "$home/.zshrc" ;;
  esac
  printf 'Gcode installed at %s\n' "$(current_binary)"
  printf 'Open a new terminal, then run: gcode\n'
  exit 0
fi

# A network failure leaves the last verified version runnable.
install_latest >/dev/null 2>&1 || true
binary=$(current_binary) || {
  echo 'No verified Gcode version is installed. Re-run the installer while online.' >&2
  exit 1
}
exec "$binary" "$@"
