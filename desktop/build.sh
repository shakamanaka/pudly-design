#!/bin/bash
set -euo pipefail

desktop_dir="$(cd "$(dirname "$0")" && pwd)"
repo_dir="$(dirname "$desktop_dir")"
node_version="24.22.3"
tauri_cli_version="2.12.6"

case "${1:-$(rustc -vV | sed -n 's/^host: //p')}" in
  aarch64-apple-darwin)
    rust_target="aarch64-apple-darwin"
    node_arch="arm64"
    node_sha256="1d64136c8a43d648d1b3bad10797a4c995b1ca032d2bde8799de43b37f058fe5"
    ;;
  x86_64-apple-darwin)
    rust_target="x86_64-apple-darwin"
    node_arch="x64"
    node_sha256="4daeec962855c1a6e66cda398a25037319dc1bbd4a0939188b3547afbbfb6490"
    ;;
  *)
    echo "Expected aarch64-apple-darwin or x86_64-apple-darwin" >&2
    exit 2
    ;;
esac

build_tmp="$(mktemp -d)"
trap 'rm -rf "$build_tmp"' EXIT
resource_dir="$desktop_dir/resources"
mkdir -p "$resource_dir"
node_release="node-v$node_version-darwin-$node_arch"
node_archive="$build_tmp/$node_release.tar.xz"
curl --fail --silent --show-error --location --retry 2 \
  "https://nodejs.org/dist/v$node_version/$node_release.tar.xz" -o "$node_archive"
echo "$node_sha256  $node_archive" | shasum -a 256 -c -
tar -x -f "$node_archive" -C "$build_tmp" "$node_release/bin/node" "$node_release/LICENSE"
install -m 0755 "$build_tmp/$node_release/bin/node" "$resource_dir/node"
install -m 0644 "$build_tmp/$node_release/LICENSE" "$resource_dir/Node-LICENSE.txt"
install -m 0644 "$repo_dir/LICENSE" "$resource_dir/Pudly-LICENSE.txt"
install -m 0644 "$repo_dir/THIRD_PARTY_NOTICES.md" "$resource_dir/THIRD_PARTY_NOTICES.md"

cd "$repo_dir"
./node_modules/.bin/esbuild server/desktop-prototype.ts --bundle --platform=node \
  --target=node24 --format=esm "--outfile=$resource_dir/engine.mjs"
VITE_PUDLY_DESKTOP_PROTOTYPE=1 ./node_modules/.bin/vite build \
  --outDir "$desktop_dir/frontend" --emptyOutDir

cd "$desktop_dir"
# An ad hoc signature avoids depending on or accessing a developer identity.
# Discard release/notarization variables when opening this local build.
env -u APPLE_ID -u APPLE_PASSWORD -u APPLE_TEAM_ID \
  -u APPLE_API_KEY -u APPLE_API_ISSUER -u APPLE_API_KEY_PATH \
  -u APPLE_CERTIFICATE -u APPLE_CERTIFICATE_PASSWORD \
  APPLE_SIGNING_IDENTITY=- \
  npm exec --yes --package "@tauri-apps/cli@$tauri_cli_version" -- \
  tauri build --ci --bundles app --target "$rust_target" -- --locked
