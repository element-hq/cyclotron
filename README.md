# Cyclotron

An interactive playground that tells the story of a Matrix room four ways,
with the live system next to the prose:

- **photon**: serverless rooms over encrypted to-device messages. The clients
  hold the room DAG; the servers only relay opaque blobs.
- **boson**: photon rooms encrypted with decentralised MLS, with the creator's
  homeserver arbitrating which commit wins.
- **hadron**: boson with one MLS leaf per user (shared by the user's devices
  through a device group of their own), joins by external commit, rooms saved
  to account data, and no arbiter.
- **lepton**: ordinary server-side rooms whose state the clients resolve
  themselves, with attested state events.

Hadron is the preferred world: it is the default everywhere below and the one
kept up to date. Its MLS trees view draws, per client, the user's device
group (a leaf per device) above the room's group as that user holds it (a
leaf per user), each with the trees of any forks held. Boson, photon and
lepton are there for comparison.

Three users (alice, bob, charlie) on three homeservers (synapse1..3) share a
room. Alice starts it and invites the others; anyone can kick. As you click,
the page shows a live sequence diagram of every HTTP exchange between the six
parties, each client's copy of the room DAG, the MLS ratchet tree and epochs
(boson), and what each server holds.

![boson: the room, the sequence diagram and each client's DAG](docs/boson-room.png)

Boson after alice kicks charlie: alice and bob are at epoch 3 with a two-leaf
tree, charlie is stuck at epoch 2 with the tree he was removed from.

![boson: MLS trees and epochs per client](docs/boson-mls.png)

Photon's servers hold no room at all, only counts of what they relayed:

![photon: what each server saw](docs/photon-servers.png)

Lepton is classic Matrix on the wire, with the client's own resolution shown
beside the server's:

![lepton: the room and each client's DAG](docs/lepton-room.png)

## Run

The images are on ghcr.io under element-hq (private), so log in with a token
that can read packages, then:

```sh
docker login ghcr.io
docker compose up                                # hadron, per .env
ARCH=boson SYNAPSE_TAG=boson docker compose up
ARCH=photon SYNAPSE_TAG=boson docker compose up  # same Synapse image
ARCH=lepton SYNAPSE_TAG=lepton docker compose up
```

Open http://localhost:8580 and pick the same world in the dropdown. Alice's
"new room" starts a run; the other panes follow whatever room alice's pane
shows. Switching worlds needs the fleet restarted with that `ARCH`;
`docker compose down -v` wipes the servers.

Caveats:

- Each pane logs its user in once and keeps the session in the browser. A
  second browser (or a cleared one) logs in another device of the same user,
  which cross-signs itself by recovering from secret storage (the first
  login enables recovery under the passphrase `cyclotron`), so both devices
  take part in the user's rooms.
- To start over: `docker compose down -v && docker compose up -d` wipes the
  servers; the panes notice their sessions are dead and log in afresh, or
  press "forget sessions" in the page.
- Lepton runs all three users on synapse1, because Synapse's MSC4242 branch
  does not federate state-DAG rooms yet.
- The images are published for linux/amd64 and linux/arm64.

## Layout

| | |
|---|---|
| `docker-compose.yml` | three synapses (sqlite, open registration) and the tap, from published images; `docker-compose.dev.yml` builds and mounts locally |
| `synapse/` | homeserver config template and start script; images are `ghcr.io/element-hq/synapse-private:{boson,lepton}` from the `matthew/boson/3-arbiter-server` and `matthew/lepton/1-sss-raw` branches of element-hq/synapse-private |
| `tap/tap.mjs` | the proxy: client API on :8581..:8583 (host side), federation TLS on :8448 (each synapse resolves its peers to the tap), the playground and its event stream on :8580 |
| `web/` | the React playground: panes, sequence diagram, DAG and MLS views, the stories |
| `clients/<arch>/` | aurora's `cyclotron.html` client page built per world by `./build-clients.sh` (tens of MB of wasm each, so not committed; baked into the `ghcr.io/element-hq/cyclotron` image) |
| `docs/` | screenshots |

The client pages come from aurora (`src/cyclotron/client.tsx` on the
`matthew/boson-3-cyclotron` and `matthew/lepton-3-cyclotron` branches): one
SDK client per iframe, aurora's room view, and a postMessage report of the
room's members, DAG export and MLS export every second. The SDK exposes
`photonExportRoom`, `photonExportMls` and `leptonExportRoom` for this.

## Building from source

Everything is in private element-hq repos (read access to each is enough),
except ruma, which is upstream with a one-line change. Boson, the preferred
world, needs only the rows in bold:

| What | Repo | Branch |
|---|---|---|
| **tap and playground** | cyclotron | `main` |
| **Synapse (boson, photon)** | synapse-private | `matthew/boson/3-arbiter-server` |
| Synapse (hadron) | synapse-private | the hadron branch, tagged `ghcr.io/element-hq/synapse-private:hadron` (not published yet: build or tag it locally) |
| client page (hadron) | aurora-priv | `matthew/hadron-cyclotron` |
| SDK (hadron) | matrix-rust-sdk-private | `matthew/hadron/cyclotron-export` plus the build shim |
| Synapse (lepton) | synapse-private | `matthew/lepton/1-sss-raw` |
| **client page (boson, photon)** | aurora-priv | `matthew/boson-3-cyclotron` |
| client page (lepton) | aurora-priv | `matthew/lepton-3-cyclotron` |
| **SDK (boson, photon)** | matrix-rust-sdk-private | `matthew/boson-wasm-cyclotron` |
| SDK (lepton) | matrix-rust-sdk-private | `matthew/lepton-wasm` |
| **OpenMLS (boson)** | openmls-dmls | `dmls-wasm-with-history`, a git dependency of the SDK over ssh, fetched by cargo |
| **ruma** | [ruma/ruma](https://github.com/ruma/ruma) | `f5e5e1c88` with `uniffi` lowered from 0.32.0 to 0.31 |

Needs: docker, node 22 with yarn, rust with the `wasm32-unknown-unknown`
target, `cargo install wasm-bindgen-cli` (the version in the SDK's
`Cargo.lock`, 0.2.128), a clang that can target wasm32, and optionally
`wasm-opt`.

### Clients

Each aurora checkout wants its SDK at `rust_modules/matrix-rust-sdk` and the
SDK wants ruma beside itself at `rust_modules/ruma-uniffi-0.31`. Boson (and
photon, from the same checkout) is all you need; lepton is optional and
needs a second checkout, set up the same way with the lepton branches.

```sh
gh=git@github.com:element-hq
git clone -b matthew/boson-3-cyclotron $gh/aurora-priv.git aurora-boson
cd aurora-boson
git clone -b matthew/boson-wasm-cyclotron $gh/matrix-rust-sdk-private.git rust_modules/matrix-rust-sdk
git clone https://github.com/ruma/ruma rust_modules/ruma-uniffi-0.31
git -C rust_modules/ruma-uniffi-0.31 checkout f5e5e1c88
sed -i.bak 's/^uniffi = { version = "0.32.0"/uniffi = { version = "0.31"/' rust_modules/ruma-uniffi-0.31/Cargo.toml
yarn install
cd ..

# from this repo (add photon for that world; LEPTON_AURORA likewise for lepton)
FERMION_AURORA=$PWD/../aurora-boson ./build-clients.sh boson
```

`build-clients.sh` sets each world's cargo features, runs aurora's
`build-wasm-bindings-{photon,lepton}.sh` (which scaffolds `bindings/wasm` in
the SDK checkout and leaves its `Cargo.toml` modified) and vite-builds the
page into `clients/<arch>/`.

### Synapse

In a synapse-private checkout of the branch, tagged as compose expects:

```sh
docker build -t ghcr.io/element-hq/synapse-private:boson -f docker/Dockerfile .
```

(Only if you want lepton: `:lepton` from the lepton branch.)

### Run

```sh
(cd web && npm install && npm run build)   # dev compose mounts web/dist
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
(cd web && npm run dev)                    # optional: the playground on :5180, proxied to the tap
```

To publish (multi-arch, needs a docker-container buildx builder: `docker buildx create --name cyclotron-multi --driver docker-container`):
`docker buildx build --builder cyclotron-multi --platform linux/amd64,linux/arm64 --push -t ghcr.io/element-hq/cyclotron:latest .`,
and for Synapse the same with `-t ghcr.io/element-hq/synapse-private:boson -f docker/Dockerfile .` in the branch checkout.
