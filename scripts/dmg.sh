#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/quickzsh-svelte-dmg.XXXXXX")"
trap 'rm -rf "$STAGE_DIR"' EXIT

BUN_VERSION="1.4.5"
BUN_DIR="${ROOT_DIR}/build/bun-${BUN_VERSION}"
mkdir -p "$BUN_DIR"

download() {
  local url="$1" file="$2" checksum="$3"
  if [[ ! -f "$file" ]]; then
    curl -fL --progress-bar -o "$file" "$url"
  fi
  echo "${checksum}  ${file}" | shasum -a 256 -c -
}

build_dmg() {
  local stage="$1" suffix="$2"
  "${ROOT_DIR}/scripts/build-app.sh" "${stage}/QuickZshSvelte.app" --arch arm64 --arch x86_64
  ln -s /Applications "${stage}/Applications"
  cp "${ROOT_DIR}/assets/dmg-layout" "${stage}/.DS_Store"

  local version
  version="$(plutil -extract CFBundleShortVersionString raw "${stage}/QuickZshSvelte.app/Contents/Info.plist")"
  local dmg="${ROOT_DIR}/build/QuickZshSvelte-${version}${suffix}.dmg"
  hdiutil create -quiet -ov -volname QuickZshSvelte -srcfolder "$stage" -format ULMO "$dmg"
  echo "Created ${dmg}"
}

BUN_RELEASE="https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}"
download "${BUN_RELEASE}/bun-darwin-aarch64.zip" "${BUN_DIR}/arm64.zip" \
  b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10
download "${BUN_RELEASE}/bun-darwin-x64-baseline.zip" "${BUN_DIR}/x86_64.zip" \
  fb0121739a7e80e7511b6bfe4d2116422b48ba18a013acadef0c425348e95891
download "https://raw.githubusercontent.com/oven-sh/bun/bun-v${BUN_VERSION}/LICENSE.md" "${BUN_DIR}/LICENSE.md" \
  362fe32c954ec829240bd7429c53d705eef08c6bfa45ffc2d02005f857cba4dd

BUNDLED="${STAGE_DIR}/bundled"
mkdir -p "${BUNDLED}/QuickZshSvelte.app/Contents/MacOS" "${BUNDLED}/QuickZshSvelte.app/Contents/Resources"
unzip -pj "${BUN_DIR}/arm64.zip" '*/bun' > "${STAGE_DIR}/bun-arm64"
unzip -pj "${BUN_DIR}/x86_64.zip" '*/bun' > "${STAGE_DIR}/bun-x86_64"
lipo -create "${STAGE_DIR}/bun-arm64" "${STAGE_DIR}/bun-x86_64" -output "${BUNDLED}/QuickZshSvelte.app/Contents/MacOS/bun"
chmod 755 "${BUNDLED}/QuickZshSvelte.app/Contents/MacOS/bun"
cp "${BUN_DIR}/LICENSE.md" "${BUNDLED}/QuickZshSvelte.app/Contents/Resources/BUN-LICENSE.md"
build_dmg "$BUNDLED" ""

mkdir "${STAGE_DIR}/without-bun"
build_dmg "${STAGE_DIR}/without-bun" "-without-bun"
