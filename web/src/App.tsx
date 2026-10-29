import { useEffect, useRef, useState } from "react";
import { Boundary } from "./Boundary";
import { DagViz } from "./DagViz";
import { MlsViz } from "./MlsViz";
import { SeqDiagram } from "./SeqDiagram";
import { ServerViz } from "./ServerViz";
import { STORIES } from "./stories";
import type { Arch, ClientReport, TapEvent } from "./types";

type User = { user: string; server: string; port: number };
/** Host-side ports of the tap's client listeners (compose publishes 808n as 858n). */
const HOST_PORT = (port: number) => port + 500;
const ARCHES: Arch[] = ["photon", "boson", "lepton"];

type VizMode = "dag" | "mls" | "server";

export function App() {
    const [arch, setArch] = useState<Arch>((localStorage.getItem("arch") as Arch) || "boson");
    const [fleetArch, setFleetArch] = useState<string>();
    const [users, setUsers] = useState<User[]>([]);
    const [events, setEvents] = useState<TapEvent[]>([]);
    const [reports, setReports] = useState<Record<string, ClientReport>>({});
    const [modes, setModes] = useState<Record<string, VizMode>>({});
    const [showQuiet, setShowQuiet] = useState(false);
    const [intro, setIntro] = useState(true);
    const frames = useRef<Record<string, HTMLIFrameElement | null>>({});

    useEffect(() => localStorage.setItem("arch", arch), [arch]);

    // The tap's stream: every HTTP exchange between the six parties.
    useEffect(() => {
        const es = new EventSource("/events");
        es.onmessage = (m) => {
            const ev = JSON.parse(m.data) as TapEvent & { arch?: string; users?: User[] };
            if (ev.kind === "hello") {
                setFleetArch(ev.arch);
                setUsers(ev.users ?? []);
                return;
            }
            setEvents((prev) => (prev.length > 3000 ? [...prev.slice(-2000), ev] : [...prev, ev]));
        };
        return () => es.close();
    }, []);

    // The client panes report their state (room, members, DAG, MLS).
    useEffect(() => {
        const onMsg = (m: MessageEvent) => {
            const r = m.data as ClientReport;
            if (r?.type !== "cyclotron") return;
            setReports((prev) => ({ ...prev, [r.user]: r }));
            // The room the creator's pane shows is the room: point the
            // other panes at it, so stale rooms from earlier runs never win.
            if (r.user === "alice") {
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
        lanes.push(u.user);
        if (!lanes.includes(u.server)) lanes.splice(lanes.length - 1, 0, u.server);
    }
    if (users[0]) lanes.splice(lanes.indexOf(users[0].server), 1), lanes.splice(1, 0, users[0].server);
    const fleetMismatch = fleetArch && fleetArch !== arch;
    // Clears the diagram; a fresh room comes from alice's "new room".
    const reset = async () => {
        await fetch("/reset", { method: "POST" });
        setEvents([]);
    };

    return (
        <div className="app">
            <header className="top">
                <div className="bar">
                    <strong>Cyclotron</strong>
                    <label>
                        world{" "}
                        <select value={arch} onChange={(e) => setArch(e.target.value as Arch)}>
                            {ARCHES.map((a) => <option key={a} value={a}>{STORIES[a].title}</option>)}
                        </select>
                    </label>
                    {fleetMismatch && <span className="warn">fleet is running {fleetArch}: restart it with ARCH={arch}</span>}
                    <button type="button" onClick={() => setIntro((v) => !v)}>{intro ? "hide" : "show"} story</button>
                    <label><input type="checkbox" checked={showQuiet} onChange={(e) => setShowQuiet(e.target.checked)} /> show polls</label>
                    <button type="button" onClick={reset}>clear diagram</button>
                </div>
                {intro && (
                    <section className="story">
                        <h1>{story.title} <small>{story.tagline}</small></h1>
                        {story.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
                    </section>
                )}
                <div className="seq">
                    <Boundary name="sequence"><SeqDiagram events={events} showQuiet={showQuiet} lanes={lanes} /></Boundary>
                </div>
            </header>
            <div className="body">
                <div className="clients">
                    {users.map((u) => (
                        <section className="pane client" key={u.user}>
                            <iframe
                                ref={(el) => { frames.current[u.user] = el; }}
                                title={u.user}
                                src={`/clients/${arch}/cyclotron.html?arch=${arch}&hs=http://${location.hostname}:${HOST_PORT(u.port)}&user=${u.user}&server=${u.server}&peers=${users.filter((o) => o !== u).map((o) => `@${o.user}:${o.server}`).join(",")}`}
                            />
                        </section>
                    ))}
                </div>
                <div className="vizes">
                    {users.map((u) => {
                        const mode = modes[u.user] ?? "dag";
                        const r = reports[u.user];
                        return (
                            <section className="pane viz" key={u.user}>
                                <div className="bar">
                                    <strong>{u.user}</strong> @ {u.server}
                                    <span className="status">
                                        {r?.status ?? "booting"}{r?.membership ? ` · ${r.membership}` : ""}
                                        {r?.resolved?.length ? ` · resolves ${r.resolved.filter((m) => m.membership === "Join").map((m) => m.userId.slice(1).split(":")[0]).join(", ")}` : ""}
                                    </span>
                                    <span className="spacer" />
                                    {(["dag", "mls", "server"] as VizMode[]).map((m) => (
                                        <button type="button" key={m} className={mode === m ? "on" : ""} onClick={() => setModes((p) => ({ ...p, [u.user]: m }))}>
                                            {m === "dag" ? "room DAG" : m === "mls" ? "MLS" : u.server}
                                        </button>
                                    ))}
                                </div>
                                <div className="vizbody">
                                    <Boundary name={`${u.user} ${mode}`}>
                                    {mode === "dag" && <DagViz events={r?.dag?.events ?? []} state={r?.dag?.state} title={`${u.user}'s copy of the room`} />}
                                    {mode === "mls" && <MlsViz mls={r?.mls} arch={arch} />}
                                    {mode === "server" && <ServerViz server={u.server} events={events} arch={arch} />}
                                    </Boundary>
                                </div>
                            </section>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
