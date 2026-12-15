import { useMemo } from "react";
import { ArbiterViz } from "./ArbiterViz";
import { DagViz } from "./DagViz";
import type { Arch, Pdu, TapEvent } from "./types";

/** What a homeserver holds, as reconstructed from the traffic through it. */
export function ServerViz({ server, events, arch, roomId }: { server: string; events: TapEvent[]; arch: Arch; roomId?: string }) {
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
    if (arch === "lepton") return <DagViz events={pdus} title={`${server}'s room DAG (from traffic)`} />;
    // The creator's server: commit reports name it as the arbiter.
    const arbiter = (arch === "boson" || arch === "hadron") && mine.some((e) => e.kind === "req" && e.body?.includes(`"arbiter":"${server}"`));
    return (
        <div className="serverwrap">
            {arbiter ? <ArbiterViz server={server} events={events} roomId={roomId} /> : <div className="caption">{server} holds no room: it relays opaque to-device messages{arch === "boson" ? " and, if it is the creator's server, arbitrates commits" : arch === "hadron" ? ", holds each user's saved rooms as encrypted account data and, for a vanilla MLS room only, sequences commits" : ""}.</div>}
            <table>
                <tbody>
                    {counts.map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td></tr>)}
                </tbody>
            </table>
        </div>
    );
}
