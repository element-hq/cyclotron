# Cyclotron

An interactive playground for three ways of building a Matrix room:

- **photon**: serverless rooms over encrypted to-device messages; the clients
  hold the DAG, the servers relay blobs.
- **boson**: photon rooms encrypted with decentralised MLS, with the room
  creator's homeserver arbitrating commits.
- **lepton**: ordinary server-side rooms whose state the clients resolve
  themselves, with attested state events.

Three users (alice, bob, charlie) on three homeservers (synapse1..3) share a
room. Alice creates it and invites the others; anyone can kick. As you click,
the page shows a live sequence diagram of every HTTP exchange between the six
parties, each client's copy of the room DAG, the MLS ratchet tree and epochs
(boson), and what each server holds.

## Run

```sh
# Synapse images: photon and boson share one (synapse-boson branch), lepton
# needs its own (synapse-lepton branch). Build them once:
(cd ../synapse-boson && docker build -t boson-synapse:latest -f docker/Dockerfile .)
(cd ../synapse-lepton && docker build -t lepton-synapse:latest -f docker/Dockerfile .)

docker compose up --build                                   # boson, per .env
ARCH=photon docker compose up --build
ARCH=lepton SYNAPSE_IMAGE=lepton-synapse:latest docker compose up --build
```

Then open http://localhost:8580 and pick the same world in the dropdown.
Switching worlds needs the fleet restarted with that `ARCH` (`docker compose
down -v` wipes the servers). Alice's "new room" starts a run; the other panes
follow whatever room alice's pane shows.

Caveats:

- Each pane logs its user in once and keeps the session in the browser. A
  second browser (or a cleared one) logs in a new device, and in photon and
  boson only a user's first device is cross-signed, so nothing can be sent to
  the new one: wipe the fleet (`down -v`) rather than reuse users from another
  browser.
- Lepton runs all three users on synapse1, because Synapse's MSC4242 branch
  does not federate state-DAG rooms yet.

## Layout

| | |
|---|---|
| `docker-compose.yml` | three synapses (sqlite, open registration) and the tap |
| `synapse/` | homeserver config template and start script |
| `tap/tap.mjs` | the proxy: client API on :8581..:8583 (host side), federation TLS on :8448 (each synapse resolves its peers to the tap), the playground and its event stream on :8580 |
| `web/` | the React playground: panes, sequence diagram, DAG and MLS views, the stories |
| `clients/<arch>/` | aurora's `cyclotron.html` client page built per world by `./build-clients.sh` (tens of MB of wasm each, so not committed) |

The client pages come from aurora (`src/cyclotron/client.tsx` on the boson
and lepton branches): one SDK client per iframe, aurora's room view, and a
postMessage report of the room's members, DAG export and MLS export every
second. The SDK exposes `photonExportRoom`, `photonExportMls` and
`leptonExportRoom` for this.

## Dev

```sh
docker compose up hs1 hs2 hs3            # the fleet
(cd tap && WEB_DIR=../web/dist node tap.mjs)   # the tap, natively
(cd web && npm run dev)                  # the playground on :5180, proxied to the tap
```
