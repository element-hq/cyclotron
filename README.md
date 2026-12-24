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

In the hadron world the page also has:

- **A key agreement selector**: X25519 (the classical MLS ciphersuite) or
  X-Wing (ML-KEM-768 with X25519, post-quantum). The suite is fixed when the
  SDK is compiled, so each is a client bundle of its own (`hadron` and
  `hadron-pq`); switching reloads the panes and wipes the servers, since a
  room is of one suite. The sequence diagram shows the size of every body,
  which is where the two differ.
- **A second device for alice**, which starts logged out: log it in to watch
  it join her device group and share her one leaf in the room.
- **Log in and out per pane**, and a **partition** button per server, which
  cuts that server off from federation until healed.
- **An axion checkbox** (off by default): the servers offer mailboxes, and
  room traffic goes to those in place of to-device messages. It needs a
  Synapse with the axion endpoints, which the published image does not have
  (there the box changes nothing).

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

The images are public, so with docker:

```sh
docker compose up        # hadron, per .env
```

Only hadron has published images. Boson, photon and lepton need a Synapse
built from branches that are not published, and client bundles built from
SDK branches that are not either, so they are not runnable from this
repository alone.

Open http://localhost:8580 and pick the same world in the dropdown (and, for
hadron, X25519 or X-Wing). Alice's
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
| `synapse/` | homeserver config template and start script; the image is `ghcr.io/element-hq/synapse/tachyon`, built from the `matthew/pub/03-hadron-witness-claim` branch of [element-hq/synapse](https://github.com/element-hq/synapse) |
| `tap/tap.mjs` | the proxy: client API on :8581..:8583 (host side), federation TLS on :8448 (each synapse resolves its peers to the tap), the playground and its event stream on :8580 |
| `web/` | the React playground: panes, sequence diagram, DAG and MLS views, the stories |
| `clients/<arch>/` | aurora's `cyclotron.html` client page built per world by `./build-clients.sh`: `hadron` and `hadron-pq` (X-Wing) (tens of MB of wasm each, so not committed; baked into the `ghcr.io/element-hq/cyclotron` image) |
| `docs/` | screenshots |

The client page comes from [aurora](https://github.com/element-hq/aurora)
(`src/cyclotron/client.tsx` on its `matthew/tachyon` branch): one SDK client
per iframe, aurora's room view, and a postMessage report of the room's
members, DAG export and MLS export every second. The SDK exposes
`photonExportRoom`, `photonExportMls` and `photonDeviceGroup` for this.

## Building from source

Everything hadron needs is public:

| What | Repo | Branch |
|---|---|---|
| tap and playground | this one | `main` |
| SDK | [matrix-rust-sdk-tachyon](https://github.com/element-hq/matrix-rust-sdk-tachyon) | `matthew/tachyon-wasm` (`matthew/tachyon` plus one commit that makes it build for the browser) |
| client page | [aurora](https://github.com/element-hq/aurora) | `matthew/tachyon` |
| Synapse | [synapse](https://github.com/element-hq/synapse) | `matthew/pub/03-hadron-witness-claim` |
| OpenMLS | [openmls-dmls](https://github.com/element-hq/openmls-dmls) | a git dependency of the SDK, fetched by cargo |
| ruma | [ruma/ruma](https://github.com/ruma/ruma) | 0.18.0 (`cc0bdeae8`) with `uniffi` lowered from 0.32.0 to 0.31 |

Needs: docker, node 22 with pnpm, rust with the `wasm32-unknown-unknown`
target, `cargo install wasm-bindgen-cli` (the version in the SDK's
`Cargo.lock`, 0.2.128), a clang that can target wasm32, and optionally
`wasm-opt`.

### Clients

The aurora checkout wants its SDK at `rust_modules/matrix-rust-sdk` and the
SDK wants ruma beside itself:

```sh
git clone -b matthew/tachyon https://github.com/element-hq/aurora ../aurora-hadron
cd ../aurora-hadron
git clone -b matthew/tachyon-wasm https://github.com/element-hq/matrix-rust-sdk-tachyon rust_modules/matrix-rust-sdk
git clone https://github.com/ruma/ruma rust_modules/ruma-0.18-uniffi-0.31
git -C rust_modules/ruma-0.18-uniffi-0.31 checkout cc0bdeae8
sed -i.bak 's/^uniffi = { version = "0.32.0"/uniffi = { version = "0.31"/' rust_modules/ruma-0.18-uniffi-0.31/Cargo.toml
pnpm install
cd -

# from this repo: both key agreements (a wasm build each)
./build-clients.sh hadron hadron-pq
```

The X-Wing bundle is built with the SDK feature `experimental-hadron-pq` and
`--cfg getrandom_backend="wasm_js"` (libcrux's `getrandom` 0.3 picks its
browser backend by that cfg); `build-clients.sh` sets both.

`build-clients.sh` sets each world's cargo features, runs aurora's
`build-wasm-bindings-photon.sh` (which scaffolds `bindings/wasm` in the SDK
checkout and leaves its `Cargo.toml` modified) and vite-builds the page into
`clients/<arch>/`.

### Synapse

```sh
git clone -b matthew/pub/03-hadron-witness-claim https://github.com/element-hq/synapse
docker build -t ghcr.io/element-hq/synapse/tachyon:latest -f synapse/docker/Dockerfile synapse
```

### Run

```sh
(cd web && npm install && npm run build)   # dev compose mounts web/dist
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
(cd web && npm run dev)                    # optional: the playground on :5180, proxied to the tap
```

To publish (multi-arch, needs a docker-container buildx builder: `docker buildx create --name cyclotron-multi --driver docker-container`):
`docker buildx build --builder cyclotron-multi --platform linux/amd64,linux/arm64 --push -t ghcr.io/element-hq/cyclotron:latest .`,
and for Synapse the same with `-t ghcr.io/element-hq/synapse/tachyon:latest -f docker/Dockerfile .` in its checkout.

## Licence

[AGPL-3.0-only](LICENSE).
