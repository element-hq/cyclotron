// Cyclotron tap: the HTTP proxy every byte between the six parties goes
// through, logged as a stream of sequence-diagram events.
//
//   :8080           playground UI (web/dist), /clients/<arch>/, /events (SSE), /reset, /partition, /wipe
//   :8081..:8083    client API of synapse1..3 (browser -> hsN:8008)
//   :8448 (TLS)     federation: synapseN resolves to us; routed by Host to hsN:8008
//
// No dependencies: node's http/https only.
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { execSync } from "node:child_process";

const ARCH = process.env.ARCH ?? "hadron";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname));
const WEB = process.env.WEB_DIR ?? path.join(ROOT, "..", "web", "dist");
const CLIENTS = process.env.CLIENTS_DIR ?? path.join(ROOT, "..", "clients");
const SERVERS = [1, 2, 3];
// Lepton: Synapse's MSC4242 branch does not federate state-DAG rooms yet
// (/invite, /send_join and friends refuse them), so all three users live on
// synapse1 and the other two servers idle.
const SINGLE = ARCH === "lepton";
const hsOf = (n) => (SINGLE ? 1 : n);
const upstream = (n) => ({ host: process.env[`HS${hsOf(n)}`] ?? `hs${hsOf(n)}`, port: 8008 });
const USERS = { 1: "alice", 2: "bob", 3: "charlie" };
// A pane is a device: `id` names it, `user` is who it logs in as. Alice has
// a second one, which starts logged out (hadron: one leaf, two devices).
const SECOND = { id: "alice2", user: USERS[1], server: `synapse${hsOf(1)}`, port: 8084, start: "out" };
const INFO = { arch: ARCH, users: SERVERS.map((n) => ({ id: USERS[n], user: USERS[n], server: `synapse${hsOf(n)}`, port: 8080 + n })), partitioned: [] };
if (ARCH === "hadron") INFO.users.splice(1, 0, SECOND);
INFO.axion = fs.existsSync("/ctl/axion");
// Servers cut off from federation: their traffic gets a 4xx, which Synapse
// does not back off from (a 5xx would cost ten minutes to heal).
const partitioned = new Set();

// ---- event stream --------------------------------------------------------
let seq = 0;
const BOOT = Date.now();     // this tap process; hop ids are only unique within one
const buffer = [];           // replayed to late subscribers
const subscribers = new Set();
const tokens = new Map();    // access token -> user name
function emit(ev) {
  ev.id = ++seq;
  ev.t = Date.now();
  buffer.push(ev);
  // Polls churn through the buffer in minutes; the arbiter's hops are the
  // ledger a shell rebuilds, so they outlive the rest.
  if (buffer.length > 3000) {
    const i = buffer.findIndex((e) => !e.arbiter);
    buffer.splice(i < 0 ? 0 : i, 1);
  }
  const line = `id: ${ev.id}\ndata: ${JSON.stringify(ev)}\n\n`;
  for (const res of subscribers) res.write(line);
}

// ---- labelling -----------------------------------------------------------
const json = (buf) => { try { return JSON.parse(buf.toString("utf8")); } catch { return undefined; } };
/** An event or room id cut to its first 9 characters. */
const sid = (s) => (s ?? "").slice(0, 9);
const short = (s) => (s ?? "").replace(/^org\.matrix\.experimental\./, "").replace(/^m\.room\./, "");
const pdu = (e) => e && e.event_id && Array.isArray(e.prev_events)
  ? { event_id: e.event_id, type: e.type, sender: e.sender, state_key: e.state_key, prev_events: e.prev_events,
      prev_state_events: e.prev_state_events, auth_events: e.auth_events, depth: e.depth, room_id: e.room_id,
      content: e.type === "m.room.member" ? { membership: e.content?.membership } : undefined }
  : undefined;

/** Describe a client-API request: a label, whether it is long-poll noise, and any PDUs it carries. */
function describeReq(method, url, body) {
  const p = url.pathname;
  const q = url.searchParams;
  let m;
  if (method === "OPTIONS") return { label: "CORS preflight", quiet: true };
  if ((m = p.match(/\/sendToDevice\/([^/]+)\//))) {
    // One copy for a recipient list the server keeps (named by `base`),
    // with whoever this send adds to or drops from it.
    if (body?.recipients) {
      const r = body.recipients;
      const who = (l) => l.map(([u, d]) => (d === "*" ? u : `${u}/${d}`)).join(", ");
      const parts = [r.base ? `list ${sid(r.base)}` : "a new list", r.add?.length ? `+ ${who(r.add)}` : "", r.remove?.length ? `- ${who(r.remove)}` : ""].filter(Boolean);
      return { label: `sendToDevice ${short(m[1])} (one copy) → ${parts.join(" ")}`, detail: { recipients: r } };
    }
    const msgs = body?.messages ?? {};
    const users = Object.keys(msgs);
    const devices = users.reduce((n, u) => n + Object.keys(msgs[u]).length, 0);
    const shared = body?.ciphertext || body?.shared ? " (shared)" : "";
    return { label: `sendToDevice ${short(m[1])} → ${users.length} user${users.length === 1 ? "" : "s"}, ${devices} device${devices === 1 ? "" : "s"}${shared}`, detail: { recipients: users } };
  }
  if (p.endsWith("/sync") || p.includes("/org.matrix.simplified_msc3575/sync") || p.includes("/unstable/org.matrix.msc3575/sync"))
    return { label: "sync (long poll)", quiet: true, sync: true };
  if (p.includes("/keys/claim")) {
    const algs = Object.values(body?.one_time_keys ?? {}).flatMap((d) => Object.values(d)).map(short);
    const counts = Object.entries(algs.reduce((c, a) => ({ ...c, [a]: (c[a] ?? 0) + 1 }), {})).map(([a, n]) => `${n} ${a}`).join(", ");
    return { label: `keys/claim ${counts || "nothing"}` };
  }
  if (p.includes("/keys/query")) return { label: `keys/query ${Object.keys(body?.device_keys ?? {}).join(", ")}` };
  if (p.includes("/keys/upload")) {
    const otks = Object.keys(body?.one_time_keys ?? {}).length;
    // The SDK re-checks its key counts with an empty upload; that is noise.
    const noop = otks === 0 && !body?.device_keys && !body?.fallback_keys;
    return { label: `keys/upload ${otks} OTKs${body?.device_keys ? " + device keys" : ""}${body?.fallback_keys ? " + fallback" : ""}`, quiet: noop };
  }
  if (p.includes("/keys/signatures/upload")) return { label: "keys/signatures/upload" };
  if (p.includes("/keys/device_signing/upload")) return { label: "cross-signing keys upload" };
  if (p.includes("/room_keys")) return { label: "key backup", quiet: true };
  if (p.endsWith("/login")) return { label: `login ${body?.identifier?.user ?? body?.user ?? ""}` };
  if (p.endsWith("/createRoom")) return { label: `createRoom "${body?.name ?? ""}" v${body?.room_version ?? "?"}` };
  if ((m = p.match(/\/rooms\/[^/]+\/invite$/))) return { label: `invite ${body?.user_id}` };
  if ((m = p.match(/\/rooms\/[^/]+\/kick$/))) return { label: `kick ${body?.user_id}` };
  if ((m = p.match(/\/rooms\/[^/]+\/join$/)) || (m = p.match(/\/join\/[^/]+$/))) return { label: "join" };
  if ((m = p.match(/\/rooms\/[^/]+\/leave$/))) return { label: "leave" };
  if ((m = p.match(/\/rooms\/[^/]+\/send\/([^/]+)\//))) return { label: `send ${short(m[1])}` };
  if ((m = p.match(/\/rooms\/[^/]+\/state\/([^/]+)/))) return { label: `${method} state ${short(m[1])}` };
  if ((m = p.match(/\/rooms\/[^/]+\/members/))) return { label: "members", quiet: true };
  if ((m = p.match(/\/rooms\/[^/]+\/messages/))) return { label: "messages (paginate)", quiet: true };
  if (p.includes("fermion.v1/rooms/") && p.endsWith("/commits")) return { label: arbiterLabel("arbiter:", method, body, q), arbiter: true };
  if (p.includes("fermion.v1/rooms/") && p.endsWith("/rulings")) return { label: `arbiter: rulings from ${q.get("from") ?? 0}`, arbiter: true };
  // Hadron saves rooms and the device group to account data: worth a hop.
  if (method === "PUT" && (m = p.match(/\/account_data\/([^/]+)$/))) return { label: `save account data ${short(decodeURIComponent(m[1]))}` };
  if (p.includes("/_synapse/admin/")) return { label: `admin ${p.split("/").slice(-1)[0]}`, quiet: true };
  if (p.includes("/versions") || p.includes("/capabilities") || p.includes("/.well-known") || p.includes("/pushrules") || p.includes("/account/whoami") || p.includes("/account_data/") || p.includes("/filter") || p.includes("/profile") || p.includes("/thumbnail") || p.includes("/presence"))
    return { label: `${method} ${p.split("/_matrix/client/")[1] ?? p}`, quiet: true };
  return { label: `${method} ${(p.split("/_matrix/client/")[1] ?? p).replace(/^(v3|r0|unstable)\//, "")}` };
}

/** Describe a client-API response. */
function describeRes(req, status, body) {
  if (req.sync) {
    if (!body) return { label: `${status}`, quiet: true };
    const rooms = body.rooms ? Object.keys(body.rooms) : Object.keys(body.rooms?.join ?? {});
    const td = body.extensions?.to_device?.events ?? body.to_device?.events ?? [];
    const pdus = [];
    for (const r of Object.values(body.rooms ?? {})) for (const e of [...(r.required_state ?? []), ...(r.timeline ?? [])]) { const x = pdu(e); if (x) pdus.push(x); }
    const quiet = rooms.length === 0 && td.length === 0;
    const parts = [];
    if (td.length) parts.push(`${td.length} to-device (${[...new Set(td.map((e) => short(e.type)))].join(", ")})`);
    if (rooms.length) parts.push(`${rooms.length} room${rooms.length === 1 ? "" : "s"}${pdus.length ? `, ${pdus.length} PDUs` : ""}`);
    return { label: quiet ? "sync: nothing new" : `sync: ${parts.join("; ")}`, quiet, pdus, toDevice: td.map((e) => ({ type: e.type, sender: e.sender })) };
  }
  if (/arbiter:? (rulings|latest|log)/.test(req.label) && body) return { label: `${status} ${body.rulings?.length ?? 0} rulings${body.commits ? `, ${Object.keys(body.commits).length} blobs` : ""}`, detail: body };
  if (/arbiter:? report/.test(req.label) && body) return { label: `${status} ${body.ruling ? `accepted, ruling #${body.ruling.index}: canonical ${sid(body.ruling.canonical)}` : "tip" in body ? `refused, tip ${sid(body.tip)}` : "no ruling"}`, detail: body };
  if (req.label.startsWith("createRoom") && body?.room_id) return { label: `${status} ${body.room_id}` };
  if (req.label.startsWith("send ") && body?.event_id) return { label: `${status} ${body.event_id}` };
  if (req.label.startsWith("keys/claim") && body) return { label: `${status} ${Object.values(body.one_time_keys ?? {}).reduce((n, d) => n + Object.keys(d).length, 0)} keys` };
  if (req.label.startsWith("keys/query") && body) return { label: `${status} ${Object.values(body.device_keys ?? {}).reduce((n, d) => n + Object.keys(d).length, 0)} devices` };
  return { label: `${status}`, quiet: req.quiet };
}

/** Describe a federation request. */
function describeFed(method, url, body) {
  const p = url.pathname;
  let m;
  if ((m = p.match(/\/federation\/v1\/send\/([^/]+)/))) {
    const pdus = (body?.pdus ?? []).map(pdu).filter(Boolean);
    const edus = body?.edus ?? [];
    const parts = [];
    if (pdus.length) parts.push(`${pdus.length} PDU${pdus.length === 1 ? "" : "s"} (${[...new Set(pdus.map((e) => short(e.type)))].join(", ")})`);
    for (const e of edus) {
      if (e.edu_type === "m.direct_to_device") parts.push(`to-device ${short(e.content?.type)} → ${Object.keys(e.content?.messages ?? {}).join(",")}`);
      else parts.push(short(e.edu_type));
    }
    return { label: `federation send: ${parts.join("; ") || "empty transaction"}`, pdus, quiet: parts.length === 0 };
  }
  if ((m = p.match(/\/federation\/v[12]\/(make_join|send_join|make_leave|send_leave|invite|get_missing_events|state|state_ids|event|backfill|event_auth)\b/)))
    return { label: `federation ${m[1]}`, pdus: [pdu(body?.event ?? body)].filter(Boolean) };
  if (p.includes("fermion.v1/rooms/")) return { label: arbiterLabel("federation arbiter", method, body, url.searchParams), arbiter: true };
  if (p.includes("/user/devices/") || p.includes("/user/keys/")) return { label: `federation ${p.split("/federation/v1/")[1]?.split("?")[0]}` };
  if (p.includes("/key/v2/server")) return { label: "federation server keys", quiet: true };
  if (p.includes("/federation/v1/version")) return { label: "federation version", quiet: true };
  return { label: `federation ${method} ${p.split("/_matrix/")[1] ?? p}` };
}

function describeFedRes(req, status, body) {
  const pdus = [];
  if (body) {
    for (const k of ["event", "pdus", "state", "auth_chain", "events"]) {
      const v = body[k];
      if (Array.isArray(v)) for (const e of v) { const x = pdu(e); if (x) pdus.push(x); }
      else { const x = pdu(v); if (x) pdus.push(x); }
    }
  }
  return { label: `${status}${pdus.length ? ` ${pdus.length} PDUs` : ""}`, pdus, quiet: req.quiet };
}

// ---- proxying ------------------------------------------------------------
const BODY_CAP = 48 * 1024;
/** A body as text for the detail panel, cut at BODY_CAP. */
/** A hop to the arbiter: a commit reported (PUT/POST, named by the epoch it
 * starts) or the latest rulings and log read (GET). */
function arbiterLabel(prefix, method, body, q) {
  if (method === "GET") return `${prefix} ${q.get("since") != null ? `log since ${q.get("since")}` : "latest"}`;
  return `${prefix} report commit ${sid(body?.epoch ?? body?.event_id)} on ${sid(body?.base)}${body?.resolves?.length ? ` resolving ${body.resolves.map(sid).join(", ")}` : ""}${body?.commit ? " with blob" : ""}`;
}

function clip(buf) {
  if (!buf || buf.length === 0) return undefined;
  const text = buf.toString("utf8", 0, Math.min(buf.length, BODY_CAP));
  return buf.length > BODY_CAP ? `${text}\n… (${buf.length - BODY_CAP} more bytes)` : text;
}
const SHOWN_HEADERS = ["content-type", "authorization", "content-length", "user-agent", "host"];
/** The headers worth showing, with bearer tokens and X-Matrix signatures shortened. */
function pick(headers) {
  const out = {};
  for (const h of SHOWN_HEADERS) if (headers[h]) out[h] = String(headers[h]).replace(/(Bearer |sig=")([^",]{8})[^",]*/, "$1$2…");
  return out;
}

function readBody(stream) {
  return new Promise((resolve) => {
    const chunks = [];
    stream.on("data", (c) => chunks.push(c));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", () => resolve(Buffer.concat(chunks)));
  });
}

async function proxy(req, res, { from, to, hs, federation }) {
  const pane = from;
  const url = new URL(req.url, "http://x");
  const body = await readBody(req);
  const parsed = json(body);
  const auth = req.headers.authorization ?? "";
  if (!federation) {
    const token = auth.replace(/^Bearer /, "") || url.searchParams.get("access_token");
    if (token && tokens.has(token)) from = tokens.get(token);
  } else {
    const m = auth.match(/origin="?([^",]+)/);
    if (m) from = m[1];
  }
  const d = federation ? describeFed(req.method, url, parsed) : describeReq(req.method, url, parsed);
  const reqEv = { kind: "req", from, to, method: req.method, path: url.pathname + url.search, ...d, headers: pick(req.headers), body: clip(body), bytes: body.length };
  emit(reqEv);
  if (federation && (partitioned.has(from) || partitioned.has(to))) {
    const rbody = JSON.stringify({ errcode: "M_UNAVAILABLE", error: `cyclotron: ${partitioned.has(to) ? to : from} is partitioned` });
    emit({ kind: "res", from: to, to: reqEv.from, status: 403, path: url.pathname, reqId: reqEv.id, label: "403 partitioned", body: rbody, ms: 0 });
    res.writeHead(403, { "content-type": "application/json" });
    return res.end(rbody);
  }

  const headers = { ...req.headers, host: `${hs.host}:${hs.port}` };
  delete headers["accept-encoding"]; // so we can read the response
  const up = http.request({ host: hs.host, port: hs.port, method: req.method, path: req.url, headers }, async (ur) => {
    const rbody = await readBody(ur);
    const rparsed = json(rbody);
    if (!federation && url.pathname.endsWith("/login") && rparsed?.access_token) {
      // By the pane that logged in: a user's two devices are two lanes.
      tokens.set(rparsed.access_token, pane);
      reqEv.from = tokens.get(rparsed.access_token);
    }
    const rd = federation ? describeFedRes(reqEv, ur.statusCode, rparsed) : describeRes(reqEv, ur.statusCode, rparsed);
    emit({ kind: "res", from: to, to: reqEv.from, status: ur.statusCode, path: url.pathname, reqId: reqEv.id, arbiter: reqEv.arbiter, ...rd, headers: pick(ur.headers), body: clip(rbody), bytes: rbody.length, ms: Date.now() - reqEv.t });
    const h = { ...ur.headers };
    delete h["content-length"]; delete h["transfer-encoding"]; delete h["content-encoding"];
    h["content-length"] = rbody.length;
    res.writeHead(ur.statusCode, h);
    res.end(rbody);
  });
  up.on("error", (e) => {
    emit({ kind: "res", from: to, to: reqEv.from, status: 502, path: url.pathname, reqId: reqEv.id, label: `502 ${e.message}` });
    res.writeHead(502); res.end(e.message);
  });
  up.end(body);
}

// Each client port also serves the client page, so every pane has its own
// origin (its own localStorage and IndexedDB) instead of sharing the shell's.
for (const n of SERVERS) {
  http.createServer((req, res) => {
    if (req.url.startsWith("/clients/")) return serveFile(res, path.normalize(path.join(CLIENTS, req.url.slice("/clients/".length).split("?")[0])));
    proxy(req, res, { from: USERS[n], to: `synapse${hsOf(n)}`, hs: upstream(n) });
  })
    .listen(8080 + n, () => console.log(`client API synapse${n} on :${8080 + n}`));
}
// The second device's own origin, onto the same homeserver.
http.createServer((req, res) => {
  if (req.url.startsWith("/clients/")) return serveFile(res, path.normalize(path.join(CLIENTS, req.url.slice("/clients/".length).split("?")[0])));
  proxy(req, res, { from: SECOND.id, to: SECOND.server, hs: upstream(1) });
}).listen(SECOND.port, () => console.log(`client API for ${SECOND.id} on :${SECOND.port}`));

// Federation: one TLS listener, routed by Host.
const certDir = process.env.CERT_DIR ?? "/tmp/cyclotron-tls";
if (!fs.existsSync(path.join(certDir, "tls.crt"))) {
  fs.mkdirSync(certDir, { recursive: true });
  execSync(`openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=synapse" -keyout ${certDir}/tls.key -out ${certDir}/tls.crt 2>/dev/null`);
}
https.createServer({ key: fs.readFileSync(path.join(certDir, "tls.key")), cert: fs.readFileSync(path.join(certDir, "tls.crt")) }, (req, res) => {
  const m = (req.headers.host ?? "").match(/^synapse(\d)/);
  if (!m) { res.writeHead(404); return res.end("unknown server"); }
  const n = Number(m[1]);
  proxy(req, res, { from: "?", to: `synapse${n}`, hs: upstream(n), federation: true });
}).listen(8448, () => console.log("federation on :8448"));

// ---- playground + stream -------------------------------------------------
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".map": "application/json" };
function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "credentialless", "cross-origin-resource-policy": "cross-origin" });
    res.end(data);
  });
}
http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    // `boot` tells a shell that kept hops from an earlier tap process (whose
    // ids restart at 0) to drop them.
    res.write(`data: ${JSON.stringify({ kind: "hello", boot: BOOT, ...INFO })}\n\n`);
    const since = Number(req.headers["last-event-id"] ?? 0);
    for (const ev of buffer) if (ev.id > since) res.write(`id: ${ev.id}\ndata: ${JSON.stringify(ev)}\n\n`);
    subscribers.add(res);
    req.on("close", () => subscribers.delete(res));
    return;
  }
  if (url.pathname === "/reset" && req.method === "POST") { buffer.length = 0; seq = 0; res.writeHead(204); return res.end(); }
  if (url.pathname === "/wipe" && req.method === "POST") {
    // ?axion=1|0: the fresh servers come up with axion on or off (start.sh).
    if (url.searchParams.has("axion")) {
      if (url.searchParams.get("axion") === "1") fs.writeFileSync("/ctl/axion", ""); else fs.rmSync("/ctl/axion", { force: true });
      INFO.axion = fs.existsSync("/ctl/axion");
    }
    // Fresh homeservers: start.sh empties /data when it sees the flag; the
    // users are registered again once each synapse is back.
    buffer.length = 0; seq = 0;
    for (const n of SERVERS) fs.writeFileSync(`/ctl/wipe${n}`, "");
    const gone = async () => { while (SERVERS.some((n) => fs.existsSync(`/ctl/wipe${n}`))) await new Promise((r) => setTimeout(r, 200)); };
    gone().then(() => Promise.all(SERVERS.map((n) => register(n, USERS[n], true)))).then(() => {
      emit({ kind: "req", from: "synapse1", to: "synapse3", method: "NOTE", path: "", label: "servers wiped" });
      res.writeHead(204); res.end();
    }, (e) => { res.writeHead(500); res.end(String(e)); });
    return;
  }
  if (url.pathname === "/partition" && req.method === "POST") {
    const server = url.searchParams.get("server");
    const on = url.searchParams.get("on") === "1";
    if (on) partitioned.add(server); else partitioned.delete(server);
    INFO.partitioned = [...partitioned];
    emit({ kind: "req", from: server, to: server, method: "NOTE", path: "", label: on ? `${server} partitioned` : `${server} healed`, partition: { server, on } });
    res.writeHead(204);
    return res.end();
  }
  if (url.pathname === "/info") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(INFO)); }
  let file = url.pathname === "/" ? "/index.html" : url.pathname;
  file = file.startsWith("/clients/") ? path.join(CLIENTS, file.slice("/clients/".length)) : path.join(WEB, file);
  serveFile(res, path.normalize(file));
}).listen(8080, () => console.log(`cyclotron (${ARCH}) on :8080`));

// ---- users ---------------------------------------------------------------
async function register(n, name, fresh = false) {
  const base = `http://${upstream(n).host}:8008`;
  for (let i = 0; i < 1200; i++) {
    try {
      const nonceRes = await fetch(`${base}/_synapse/admin/v1/register`);
      if (!nonceRes.ok) throw new Error(String(nonceRes.status));
      const { nonce } = await nonceRes.json();
      const mac = createHmac("sha1", "cyclotron").update(`${nonce}\0${name}\0secret\0notadmin`).digest("hex");
      const r = await fetch(`${base}/_synapse/admin/v1/register`, { method: "POST", body: JSON.stringify({ nonce, username: name, password: "secret", mac }) });
      // After a wipe "exists" means the old synapse is still answering.
      if (r.ok || (r.status === 400 && !fresh)) { console.log(`@${name}:synapse${hsOf(n)} ${r.ok ? "registered" : "exists"}`); return; }
      throw new Error(`${r.status} ${await r.text()}`);
    } catch (e) {
      if (i % 10 === 0) console.log(`waiting for synapse${n}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
for (const n of SERVERS) register(n, USERS[n]);
