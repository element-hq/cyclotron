import { useMemo, useState } from "react";
import { Resizable } from "re-resizable";
import { Json } from "./Json";
import type { Pdu } from "./types";

const W = 118;
const H = 30;
const GX = 14;
const GY = 26;

const short = (t: string) => t.replace(/^org\.matrix\.experimental\./, "").replace(/^m\.room\./, "");
const who = (s: string) => (s ?? "").replace(/^@/, "").split(":")[0];
const prev = (e: Pdu) => e.prev_events ?? [];

/** Lay a room DAG out by depth (longest path from the create event) and draw it. */
export function DagViz({ events, state, title }: { events: Pdu[]; state?: [string, string, string][]; title: string }) {
    // Hovering previews a node in the pane; clicking pins it until clicked again.
    const [pinnedId, setPinnedId] = useState<string>();
    const [hoverId, setHoverId] = useState<string>();
    const selectedId = pinnedId ?? hoverId;
    const layout = useMemo(() => {
        const byId = new Map(events.map((e) => [e.event_id, e]));
        const depth = new Map<string, number>();
        const d = (id: string, seen = new Set<string>()): number => {
            if (depth.has(id)) return depth.get(id)!;
            const e = byId.get(id);
            if (!e || seen.has(id)) return 0;
            seen.add(id);
            const v = prev(e).length ? 1 + Math.max(...prev(e).map((p) => d(p, seen))) : 0;
            depth.set(id, v);
            return v;
        };
        for (const e of events) d(e.event_id);
        const layers = new Map<number, Pdu[]>();
        for (const e of events) {
            const k = depth.get(e.event_id) ?? 0;
            if (!layers.has(k)) layers.set(k, []);
            layers.get(k)!.push(e);
        }
        const pos = new Map<string, { x: number; y: number }>();
        let maxCols = 1;
        for (const [k, es] of layers) {
            es.sort((a, b) => a.event_id.localeCompare(b.event_id));
            maxCols = Math.max(maxCols, es.length);
            es.forEach((e, i) => pos.set(e.event_id, { x: i * (W + GX) + GX, y: k * (H + GY) + GY }));
        }
        const current = new Set((state ?? []).map(([, , id]) => id));
        const referenced = new Set(events.flatMap(prev));
        return { pos, layers: layers.size, maxCols, current, heads: events.filter((e) => !referenced.has(e.event_id)).map((e) => e.event_id) };
    }, [events, state]);

    if (!events.length) return <div className="empty">{title}: no room yet</div>;
    const width = layout.maxCols * (W + GX) + GX;
    const height = layout.layers * (H + GY) + GY;
    const selected = events.find((e) => e.event_id === selectedId);
    return (
        <div className="dagwrap">
            <div className="dagmain">
            <div className="caption">{title}: {events.length} events, {layout.heads.length} head{layout.heads.length === 1 ? "" : "s"}</div>
            <div className="dagscroll">
                <svg width={width} height={height}>
                    {events.flatMap((e) =>
                        prev(e).map((p) => {
                            const a = layout.pos.get(p);
                            const b = layout.pos.get(e.event_id);
                            if (!a || !b) return null;
                            return <line key={`${p}-${e.event_id}`} x1={a.x + W / 2} y1={a.y + H} x2={b.x + W / 2} y2={b.y} className="edge" />;
                        }),
                    )}
                    {events.map((e) => {
                        const p = layout.pos.get(e.event_id)!;
                        const isState = e.state_key !== undefined;
                        const cls = `node ${isState ? "state" : "msg"} ${layout.current.has(e.event_id) ? "current" : ""} ${layout.heads.includes(e.event_id) ? "head" : ""} ${e.type.includes("commit") ? "commit" : ""} ${e.event_id === selectedId ? "selected" : ""}`;
                        return (
                            <g key={e.event_id} transform={`translate(${p.x},${p.y})`} className={cls} onClick={() => setPinnedId(e.event_id === pinnedId ? undefined : e.event_id)} onMouseEnter={() => setHoverId(e.event_id)} onMouseLeave={() => setHoverId((h) => (h === e.event_id ? undefined : h))}>
                                <rect width={W} height={H} rx={5} />
                                <text x={6} y={13} className="t">{short(e.type)}{e.type === "m.room.member" ? ` ${e.content?.membership ?? ""}` : ""}</text>
                                <text x={6} y={25} className="s">{who(e.sender)}{isState && e.state_key && e.type === "m.room.member" ? ` → ${who(e.state_key)}` : ""}</text>
                            </g>
                        );
                    })}
                </svg>
            </div>
            </div>
            {selected && (
                <Resizable className="detail" defaultSize={{ width: 360, height: "100%" }} minWidth={200} enable={{ left: true }}>
                    <div className="hop">
                        <div className="caption">{short(selected.type)} · {pinnedId ? "click the node again to close" : "hovering; click the node to pin"}</div>
                        <Json text={JSON.stringify(selected)} />
                    </div>
                </Resizable>
            )}
        </div>
    );
}
