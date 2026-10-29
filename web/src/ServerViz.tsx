import { useMemo } from "react";
import { DagViz } from "./DagViz";
import type { Arch, Pdu, TapEvent } from "./types";

/** What a homeserver holds, as reconstructed from the traffic through it. */
export function ServerViz({ server, events, arch }: { server: string; events: TapEvent[]; arch: Arch }) {
    const mine = useMemo(() => events.filter((e) => e.from === server || e.to === server), [events, server]);
    const pdus = useMemo(() => {
        const m = new Map<string, Pdu>();
        for (const e of mine) for (const p of e.pdus ?? []) m.set(p.event_id, p);
        return [...m.values()];
    }, [mine]);
    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const e of mine) {
            if (e.kind !== "req" || e.quiet) continue;
            const k = e.label.split(":")[0].split(" ").slice(0, 2).join(" ");
            c[k] = (c[k] ?? 0) + 1;
        }
        return Object.entries(c).sort((a, b) => b[1] - a[1]);
    }, [mine]);
    const rulings = mine.filter((e) => e.arbiter && e.kind === "res" && e.detail);
    if (arch === "lepton") return <DagViz events={pdus} title={`${server}'s room DAG (from traffic)`} />;
    return (
        <div className="serverwrap">
            <div className="caption">{server} holds no room: it relays opaque to-device messages{arch === "boson" ? " and, if it is the creator's server, arbitrates commits" : ""}.</div>
            <table>
                <tbody>
                    {counts.map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td></tr>)}
                </tbody>
            </table>
            {rulings.length > 0 && (
                <pre className="tip static">{rulings.slice(-5).map((r) => JSON.stringify(r.detail)).join("\n")}</pre>
            )}
        </div>
    );
}
