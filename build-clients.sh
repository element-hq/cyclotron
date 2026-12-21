#!/usr/bin/env bash
# Build the per-world client bundles into clients/<arch>/: rebuild aurora's
# wasm SDK bindings with that world's cargo features, then vite-build its
# cyclotron page. Needs the aurora checkouts with their SDK worktrees in
# place: photon and boson both come from the fermion checkout (aurora's
# boson branch; its SDK carries photon, and boson is photon plus the
# experimental-fermion feature, so the same aurora script builds either),
# lepton from the lepton checkout.
#
# Only needed to run the tap from docker-compose.dev.yml, which mounts
# clients/; the published ghcr.io/element-hq/cyclotron image has them baked in.
#
#   ./build-clients.sh boson            # one world
#   ./build-clients.sh photon boson lepton
#   SKIP_WASM=1 ./build-clients.sh boson  # bindings already built for this world
set -euo pipefail
OUT="$(cd "$(dirname "$0")" && pwd)/clients"
# An aurora worktree of its own: the shared boson checkout gets rebuilt by the smoke rig.
FERMION_AURORA="${FERMION_AURORA:-$HOME/workspace-fermion/aurora-cyclotron}"
# Hadron: its own aurora worktree (matthew/tachyon-cyclotron), whose SDK is
# matrix-rust-sdk-tachyon at matthew/tachyon.
HADRON_AURORA="${HADRON_AURORA:-$HOME/workspace-hadron/aurora-cyclotron-tachyon}"
LEPTON_AURORA="${LEPTON_AURORA:-$HOME/workspace-lepton/aurora-priv}"

for arch in "$@"; do
  case "$arch" in
    photon) dir=$FERMION_AURORA; feats='["js", "indexeddb", "experimental-photon"]'; script=./build-wasm-bindings-photon.sh ;;
    boson)  dir=$FERMION_AURORA; feats='["js", "indexeddb", "experimental-photon", "experimental-fermion"]'; script=./build-wasm-bindings-photon.sh ;;
    hadron) dir=$HADRON_AURORA; feats='["js", "indexeddb", "experimental-photon", "experimental-fermion", "experimental-hadron", "experimental-axion"]'; script=./build-wasm-bindings-photon.sh ;;
    # Hadron on the X-Wing ciphersuite: a build of its own (the suite is fixed when the SDK is compiled).
    hadron-pq) dir=$HADRON_AURORA; feats='["js", "indexeddb", "experimental-photon", "experimental-fermion", "experimental-hadron", "experimental-axion", "experimental-hadron-pq"]'; script=./build-wasm-bindings-photon.sh ;;
    lepton) dir=$LEPTON_AURORA; feats='["js", "indexeddb", "experimental-lepton"]'; script=./build-wasm-bindings-lepton.sh ;;
    *) echo "unknown world $arch" >&2; exit 1 ;;
  esac
  echo "== $arch: $dir"
  (
    # libcrux's getrandom 0.3 picks its browser backend by a cfg.
    [ "$arch" = hadron-pq ] && export CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS='--cfg getrandom_backend="wasm_js"'
    cd "$dir"
    sed -i.bak "s/^  features: .*/  features: $feats/" ubrn.config.yaml && rm -f ubrn.config.yaml.bak
    # The generated bindings are cached per world, so a page-only change
    # (SKIP_WASM) needs no wasm rebuild even when another world built last.
    cache=".generated-$arch"
    if [ -n "${SKIP_WASM:-}" ] && [ -d "$cache" ]; then
      rm -rf src/generated && cp -R "$cache/generated" src/generated && cp "$cache/index.web.ts" src/index.web.ts
    elif [ -z "${SKIP_WASM:-}" ]; then
      "$script"
      rm -rf "$cache" && mkdir -p "$cache" && cp -R src/generated "$cache/generated" && cp src/index.web.ts "$cache/index.web.ts"
    fi
    rm -rf "$OUT/$arch"
    npx vite build --outDir "$OUT/$arch" --base "/clients/$arch/" --emptyOutDir
  )
done
echo "== done: $(du -sh "$OUT"/* | tr '\n' ' ')"
