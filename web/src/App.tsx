import type React from "react";
import { useEffect, useRef, useState } from "react";
import { Resizable } from "re-resizable";
import { Boundary } from "./Boundary";
import { DagViz } from "./DagViz";
import { EpochViz } from "./EpochViz";
import { MlsViz } from "./MlsViz";
import { SeqDiagram } from "./SeqDiagram";
import { ServerViz } from "./ServerViz";
import { STORIES } from "./stories";
import type { Arch, ClientReport, TapEvent } from "./types";

/** A pane: one device. `id` names it; `user` is who it logs in as. */
type User = { id: string; user: string; server: string; port: number; start?: string };
/** Host-side ports of the tap's client listeners (compose publishes 808n as 858n). */
const HOST_PORT = (port: number) => port + (Number(location.port) || 8580) - 8080;
const ARCHES: Arch[] = ["hadron", "boson", "photon", "lepton"];

/** A member's short name. Hadron names members in the DAG by key (@key:key.invalid), not by user id. */
const name = (userId: string) => (userId.endsWith(":key.invalid") ? `${userId.slice(1, 7)}…` : userId.slice(1).split(":")[0]);

type VizMode = "dag" | "epochs" | "mls" | "server";

export function App() {
    const [arch, setArch] = useState<Arch>((localStorage.getItem("arch") as Arch) || "hadron");
    const [fleetArch, setFleetArch] = useState<string>();
    // Hadron's MLS ciphersuite: fixed when the SDK is compiled, so each has its own client bundle.
    const [pq, setPq] = useState(localStorage.getItem("pq") === "1");
    const bundle = arch === "hadron" && pq ? "hadron-pq" : arch;
    // Whether the homeservers offer axion (mailboxes); a client uses it wherever they do.
    const [axion, setAxion] = useState(false);
    const [users, setUsers] = useState<User[]>([]);
    const [events, setEvents] = useState<TapEvent[]>([]);
    const [reports, setReports] = useState<Record<string, ClientReport>>({});
    const [modes, setModes] = useState<Record<string, VizMode>>({});
    const [partitioned, setPartitioned] = useState<string[]>([]);
    const togglePartition = (server: string) => void fetch(`/partition?server=${server}&on=${partitioned.includes(server) ? 0 : 1}`, { method: "POST" });
    // Row heights in px, shared by the client and viz columns.
    const [heights, setHeights] = useState<(number | undefined)[]>([]);
    const setHeight = (i: number, h: number) => setHeights((p) => (p[i] === h ? p : Object.assign([...p], { [i]: h })));
    const [showQuiet, setShowQuiet] = useState(false);
    const [q, setQ] = useState("");
    const [intro, setIntro] = useState(false);
    const frames = useRef<Record<string, HTMLIFrameElement | null>>({});

    useEffect(() => localStorage.setItem("arch", arch), [arch]);

    // The tap's stream: every HTTP exchange between the six parties.
    useEffect(() => {
        const es = new EventSource("/events");
        let boot: number | undefined;
        es.onmessage = (m) => {
            const ev = JSON.parse(m.data) as TapEvent & { arch?: string; users?: User[]; partitioned?: string[]; boot?: number; axion?: boolean };
            if (ev.kind === "hello") {
                // A restarted tap numbers its hops from 0 again: ours would
                // collide with them.
                if (boot !== undefined && ev.boot !== boot) setEvents([]);
                boot = ev.boot;
                setFleetArch(ev.arch);
                setAxion(!!ev.axion);
                setUsers(ev.users ?? []);
                setPartitioned(ev.partitioned ?? []);
                return;
            }
            if (ev.partition) setPartitioned((p) => (ev.partition!.on ? [...new Set([...p, ev.partition!.server])] : p.filter((s) => s !== ev.partition!.server)));
            setEvents((prev) => {
                // The stream replays its buffer on reconnect: never append a hop twice.
                if (prev.some((p) => p.id === ev.id && p.t === ev.t)) return prev;
                // Trim polls first: the arbiter's hops are the ledger ArbiterViz rebuilds.
                return prev.length > 3000 ? [...prev.filter((e, i) => e.arbiter || i >= prev.length - 2000), ev] : [...prev, ev];
            });
        };
        return () => es.close();
    }, []);

    // The client panes report their state (room, members, DAG, MLS).
    useEffect(() => {
        const onMsg = (m: MessageEvent) => {
            const r = m.data as ClientReport;
            if (r?.type !== "cyclotron") return;
            setReports((prev) => ({ ...prev, [r.pane ?? r.user]: r }));
            // The room the creator's pane shows is the room: point the
            // other panes at it, so stale rooms from earlier runs never win.
            if ((r.pane ?? r.user) === "alice") {
                for (const [user, f] of Object.entries(frames.current)) {
                    if (user !== "alice") f?.contentWindow?.postMessage({ cmd: "focus", roomId: r.roomId }, "*");
                }
            }
        };
        window.addEventListener("message", onMsg);
        return () => window.removeEventListener("message", onMsg);
    }, []);

    // Debugging hook: the latest reports and the stream, from the console.
    (window as unknown as { cyclotron: unknown }).cyclotron = { reports, events };

    const story = STORIES[arch];
    // Lifelines: each client next to its server; servers between the clients.
    const lanes: string[] = [];
    for (const u of users) {
        lanes.push(u.id);
        if (!lanes.includes(u.server)) lanes.splice(lanes.length - 1, 0, u.server);
    }
    if (users[0]) lanes.splice(lanes.indexOf(users[0].server), 1), lanes.splice(1, 0, users[0].server);
    const fleetMismatch = fleetArch && fleetArch !== arch;
    // Clears the diagram; a fresh room comes from alice's "new room".
    const reset = async () => {
        await fetch("/reset", { method: "POST" });
        setEvents([]);
    };
    // `since`: when a wipe began; a pane that has logged in since keeps that session.
    const forget = (since?: number) => { for (const f of Object.values(frames.current)) f?.contentWindow?.postMessage({ cmd: "forget", since }, "*"); };
    const [wiping, setWiping] = useState(false);
    // Fresh homeservers, then fresh panes: the old sessions are gone.
    const wipe = async (query = "") => {
        setWiping(true);
        const began = Date.now();
        try { await fetch(`/wipe${query}`, { method: "POST" }); setEvents([]); forget(began); } finally { setWiping(false); }
    };

    return (
        <div className="app">
            <Resizable className="top" defaultSize={{ width: "100%", height: "42vh" }} minHeight={120} enable={{ bottom: true }}>
                <div className="bar">
                    <strong>Cyclotron</strong>
                    <label>
                        world{" "}
                        <select value={arch} onChange={(e) => setArch(e.target.value as Arch)}>
                            {ARCHES.map((a) => <option key={a} value={a}>{STORIES[a].title}</option>)}
                        </select>
                    </label>
                    {arch === "hadron" && (
                        <label title="The MLS ciphersuite's key agreement. Groups, KeyPackages and stores of one cannot be read by the other, so switching cleans the servers and forgets every session.">
                            KEM{" "}
                            <select value={pq ? "1" : "0"} disabled={wiping} onChange={(e) => { localStorage.setItem("pq", e.target.value); setPq(e.target.value === "1"); void wipe(); }}>
                                <option value="0">X25519</option>
                                <option value="1">X-Wing (ML-KEM-768 + X25519)</option>
                            </select>
                        </label>
                    )}
                    {arch === "hadron" && (
                        <label title="Axion: members are reached by mailboxes the homeserver cannot link to a user, in place of to-device. Switching cleans the servers and forgets every session.">
                            <input type="checkbox" checked={axion} disabled={wiping} onChange={(e) => { setAxion(e.target.checked); void wipe(`?axion=${e.target.checked ? 1 : 0}`); }} /> axion
                        </label>
                    )}
                    {fleetMismatch && <span className="warn">fleet is running {fleetArch}: restart it with ARCH={arch}</span>}
                    <button type="button" onClick={() => setIntro((v) => !v)}>{intro ? "hide" : "show"} story</button>
                    <label><input type="checkbox" checked={showQuiet} onChange={(e) => setShowQuiet(e.target.checked)} /> show polls</label>
                    <button type="button" onClick={reset}>clear diagram</button>
                    <input className="filter" type="search" placeholder="filter hops…" title="Show only the hops whose request or response contains this; matches are highlighted" value={q} onChange={(e) => setQ(e.target.value)} />
                    <button type="button" title="Drop the panes' stored sessions (after wiping the fleet with docker compose down -v)" onClick={() => forget()}>forget sessions</button>
                    <button type="button" disabled={wiping} title="Fresh homeservers (empty databases, users re-registered), then forget the panes' sessions" onClick={() => void wipe()}>{wiping ? "wiping…" : "clean servers"}</button>
                </div>
                {intro && (
                    <section className="story">
                        <h1>{story.title} <small>{story.tagline}</small></h1>
                        {story.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
                    </section>
                )}
                <div className="seq">
                    <Boundary name="sequence"><SeqDiagram events={events} showQuiet={showQuiet} lanes={lanes} partitioned={partitioned} q={q} /></Boundary>
                </div>
            </Resizable>
            <div className="body">
                <Resizable className="clients" defaultSize={{ width: "50%", height: "100%" }} minWidth={200} enable={{ right: true }}>
                    {users.map((u, i) => (
                        <Pane key={u.id} last={i === users.length - 1} rows={users.length} className="client" height={heights[i]} onResize={(h) => setHeight(i, h)}>
                            <iframe
                                ref={(el) => { frames.current[u.id] = el; }}
                                title={u.id}
                                src={`http://${location.hostname}:${HOST_PORT(u.port)}/clients/${bundle}/cyclotron.html?arch=${arch}&hs=http://${location.hostname}:${HOST_PORT(u.port)}&user=${u.user}&pane=${u.id}&start=${u.start ?? "in"}&server=${u.server}&peers=${[...new Set(users.filter((o) => o.user !== u.user).map((o) => `@${o.user}:${o.server}`))].join(",")}`}
                            />
                        </Pane>
                    ))}
                </Resizable>
                <div className="vizes">
                    {users.map((u, i) => {
                        const mode = modes[u.id] ?? "dag";
                        const r = reports[u.id];
                        const out = r?.status === "logged out";
                        return (
                            <Pane key={u.id} last={i === users.length - 1} rows={users.length} className="viz" height={heights[i]} onResize={(h) => setHeight(i, h)}>
                                <div className="bar">
                                    <strong>{u.user}</strong>{u.id !== u.user ? " (second device)" : ""} @ {u.server}
                                    <button type="button" title={out ? `log in a new device of ${u.user}'s` : "log this device out"} onClick={() => frames.current[u.id]?.contentWindow?.postMessage({ cmd: out ? "login" : "logout" }, "*")}>
                                        {out ? "log in" : "log out"}
                                    </button>
                                    <button type="button" className={`partition ${partitioned.includes(u.server) ? "on" : ""}`} title={`${partitioned.includes(u.server) ? "reconnect" : "cut off"} ${u.server}'s federation`} onClick={() => togglePartition(u.server)}>
                                        {partitioned.includes(u.server) ? "heal" : "partition"}
                                    </button>
                                    <span className="status" title="status · membership as the SDK sees it · the joined members this client's own state resolution of its DAG yields">
                                        {r?.status ?? "booting"}{r?.membership ? ` · ${r.membership}` : ""}
                                        {r?.resolved?.length ? ` · resolved members: ${r.resolved.filter((m) => m.membership === "Join").map((m) => name(m.userId)).join(", ")}` : ""}
                                    </span>
                                    <span className="spacer" />
                                    {(["dag", "epochs", "mls", "server"] as VizMode[]).map((m) => (
                                        <button type="button" key={m} className={mode === m ? "on" : ""} onClick={() => setModes((p) => ({ ...p, [u.id]: m }))}>
                                            {m === "dag" ? "room DAG" : m === "epochs" ? "epochs" : m === "mls" ? (arch === "hadron" ? "MLS trees" : "MLS tree") : u.server}
                                        </button>
                                    ))}
                                </div>
                                <div className="vizbody">
                                    <Boundary name={`${u.id} ${mode}`}>
                                    {mode === "dag" && <DagViz events={r?.dag?.events ?? []} state={r?.dag?.state} title={`${u.user}'s copy of the room`} />}
                                    {mode === "epochs" && <EpochViz mls={r?.mls} events={r?.dag?.events ?? []} arch={arch} />}
                                    {mode === "mls" && <MlsViz mls={r?.mls} devices={r?.devices} arch={arch} user={u.user} />}
                                    {mode === "server" && <ServerViz server={u.server} events={events} arch={arch} roomId={r?.roomId} />}
                                    </Boundary>
                                </div>
                            </Pane>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

/**
 * A stacked pane: resizable from its bottom edge, except the last, which fills
 * what is left. Its height is shared, so the client and viz rows stay aligned.
 */
function Pane({ last, rows, className, height, onResize, children }: { last: boolean; rows: number; className: string; height?: number; onResize: (h: number) => void; children: React.ReactNode }) {
    if (last) return <section className={`pane ${className} last`}>{children}</section>;
    return (
        <Resizable
            as="section"
            className={`pane ${className}`}
            size={{ width: "100%", height: height ?? `${100 / rows}%` }}
            minHeight={60}
            enable={{ bottom: true }}
            onResize={(_e, _dir, el) => onResize(el.offsetHeight)}
        >
            {children}
        </Resizable>
    );
}
