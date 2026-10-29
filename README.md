# Cyclotron

An interactive playground that tells the story of a Matrix room three ways,
with the live system next to the prose:

- **photon**: serverless rooms over encrypted to-device messages. The clients
  hold the room DAG; the servers only relay opaque blobs.
- **boson**: photon rooms encrypted with decentralised MLS, with the creator's
  homeserver arbitrating which commit wins.
- **lepton**: ordinary server-side rooms whose state the clients resolve
  themselves, with attested state events.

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
docker compose up                                # boson, per .env
ARCH=photon docker compose up                    # same Synapse image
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

## Dev

```sh
./build-clients.sh photon boson lepton   # needs the aurora checkouts, see the script
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
(cd web && npm run dev)                  # the playground on :5180, proxied to the tap
```

To publish (multi-arch, needs a docker-container buildx builder: `docker buildx create --name cyclotron-multi --driver docker-container`):
`docker buildx build --builder cyclotron-multi --platform linux/amd64,linux/arm64 --push -t ghcr.io/element-hq/cyclotron:latest .`,
and for Synapse the same with `-t ghcr.io/element-hq/synapse-private:boson -f docker/Dockerfile .` in the branch checkout.
