#!/usr/bin/env bash
# Build the per-world client bundles into clients/<arch>/: rebuild aurora's
# wasm SDK bindings with that world's cargo features, then vite-build its
# cyclotron page. Needs the aurora checkouts (boson branch for photon and
# boson, lepton branch for lepton) with their SDK worktrees in place.
#
#   ./build-clients.sh boson            # one world
#   ./build-clients.sh photon boson lepton
#   SKIP_WASM=1 ./build-clients.sh boson  # bindings already built for this world
set -euo pipefail
OUT="$(cd "$(dirname "$0")" && pwd)/clients"
# An aurora worktree of its own: the shared boson checkout gets rebuilt by the smoke rig.
BOSON_AURORA="${BOSON_AURORA:-$HOME/workspace-fermion/aurora-cyclotron}"
LEPTON_AURORA="${LEPTON_AURORA:-$HOME/workspace-lepton/aurora-priv}"

for arch in "$@"; do
  case "$arch" in
    photon) dir=$BOSON_AURORA; feats='["js", "indexeddb", "experimental-photon"]'; script=./build-wasm-bindings-photon.sh ;;
    boson)  dir=$BOSON_AURORA; feats='["js", "indexeddb", "experimental-photon", "experimental-fermion"]'; script=./build-wasm-bindings-photon.sh ;;
    lepton) dir=$LEPTON_AURORA; feats='["js", "indexeddb", "experimental-lepton"]'; script=./build-wasm-bindings-lepton.sh ;;
    *) echo "unknown world $arch" >&2; exit 1 ;;
  esac
  echo "== $arch: $dir"
  (
    cd "$dir"
    sed -i.bak "s/^  features: .*/  features: $feats/" ubrn.config.yaml && rm -f ubrn.config.yaml.bak
    [ -n "${SKIP_WASM:-}" ] || "$script"
    rm -rf "$OUT/$arch"
    npx vite build --outDir "$OUT/$arch" --base "/clients/$arch/" --emptyOutDir
  )
done
echo "== done: $(du -sh "$OUT"/* | tr '\n' ' ')"
