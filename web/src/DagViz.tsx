import { useMemo, useState } from "react";
import { Resizable } from "re-resizable";
import { Json } from "./Json";
import type { Pdu } from "./types";

const W = 118;
const H = 30;
const GX = 14;
const GY = 26;

const short = (t: string) => t.replace(/^org\.matrix\.experimental\./, "").replace(/^m\.room\./, "");
/** A user's short name; a member key (`@<key>:key.invalid`) is the first six characters of the key. */
const bare = (s: string) => ((s ?? "").endsWith(":key.invalid") ? `${s.slice(1, 7)}…` : (s ?? "").replace(/^@/, "").split(":")[0]);
const prev = (e: Pdu) => e.prev_events ?? [];
const prevState = (e: Pdu) => e.prev_state_events ?? [];
/** A cubic spline from the bottom of node a to the top of node b, both w by h. */
export const spline = (a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number, dx = 0) => {
    // The path starts 7px below the parent: the arrowhead (8px, base at the
    // path start, tip towards the parent) then touches the node, and the
    // curve leaves its base vertically.
    const x1 = a.x + w / 2 + dx, y1 = a.y + h + 7, x2 = b.x + w / 2 + dx, y2 = b.y;
    const m = (y1 + y2) / 2;
    return `M${x1},${y1} C${x1},${m} ${x2},${m} ${x2},${y2}`;
};
/** Arrowhead markers: `arrow` for prev edges, `sarrow` (red) for state edges; placed at the path start, base on the path, tip pointing at the parent. */
export const Arrowheads = () => (
    <defs>
        <marker id="arrow" viewBox="0 0 8 8" refX={0} refY={4} markerWidth={7} markerHeight={7} orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" className="arrowhead" /></marker>
        <marker id="sarrow" viewBox="0 0 8 8" refX={0} refY={4} markerWidth={7} markerHeight={7} orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" className="sarrowhead" /></marker>
    </defs>
);

/** Lay a room DAG out by depth (longest path from the create event over prev and prev_state edges) and draw it. */
export function DagViz({ events, state, title }: { events: Pdu[]; state?: [string, string, string][]; title: string }) {
    // Hovering previews a node in the pane; clicking pins it until clicked again.
    const [pinnedId, setPinnedId] = useState<string>();
    const [hoverId, setHoverId] = useState<string>();
    const selectedId = pinnedId ?? hoverId;
    // Members named by key are shown by the address their member event gives (its first locator).
    const who = useMemo(() => {
        const names = new Map<string, string>();
        for (const e of events) {
            const id = e.content?.locators?.[0]?.id;
            if (e.type === "m.room.member" && e.state_key && typeof id === "string") names.set(e.state_key, bare(id));
        }
        return (s: string) => names.get(s) ?? bare(s);
    }, [events]);
    const layout = useMemo(() => {
        const byId = new Map(events.map((e) => [e.event_id, e]));
        const depth = new Map<string, number>();
        const d = (id: string, seen = new Set<string>()): number => {
            if (depth.has(id)) return depth.get(id)!;
            const e = byId.get(id);
            if (!e || seen.has(id)) return 0;
            seen.add(id);
            // Below every parent we hold, state parents included: an event
            // whose prev_events predate the invite would otherwise float up.
            const parents = [...prev(e), ...prevState(e)].filter((p) => byId.has(p));
            const v = parents.length ? 1 + Math.max(...parents.map((p) => d(p, seen))) : 0;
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
            <div className="caption">
                {title}: {events.length} events, {layout.heads.length} head{layout.heads.length === 1 ? "" : "s"}
            </div>
            <svg className="dagkey" width={90} height={8 * 16}>
                <Arrowheads />
                    <g className="node msg"><rect x={0} y={1} width={14} height={10} rx={2} /></g>
                    <text x={18} y={10}>message</text>
                    <g className="node state"><rect x={0} y={17} width={14} height={10} rx={2} /></g>
                    <text x={18} y={26}>state</text>
                    <g className="node state current"><rect x={0} y={33} width={14} height={10} rx={2} /></g>
                    <text x={18} y={42}>current state</text>
                    <g className="node commit"><rect x={0} y={49} width={14} height={10} rx={2} /></g>
                    <text x={18} y={58}>commit</text>
                    <g className="node msg head"><rect x={0} y={65} width={14} height={10} rx={2} /></g>
                    <text x={18} y={74}>head</text>
                    <path d="M2,86 H16" className="edge" markerStart="url(#arrow)" />
                    <text x={18} y={90}>prev</text>
                    <path d="M2,102 H16" className="sedge" markerStart="url(#sarrow)" />
                    <text x={18} y={106}>prev_state</text>
                    <path d="M2,118 H16" className="sedge missing" markerStart="url(#sarrow)" />
                    <text x={18} y={122}>not held</text>
            </svg>
            <div className="dagscroll">
                <svg width={width} height={height}>
                    <Arrowheads />
                    {events.flatMap((e) => {
                        const b = layout.pos.get(e.event_id)!;
                        return [
                            ...prev(e).map((p) => {
                                const a = layout.pos.get(p);
                                return a && <path key={`${p}-${e.event_id}`} d={spline(a, b, W, H)} className="edge" markerStart="url(#arrow)" />;
                            }),
                            // State edges, offset so they do not hide a prev edge to the same node;
                            // one to an event this pane does not hold becomes a dashed stub.
                            ...prevState(e).map((p) => {
                                const a = layout.pos.get(p);
                                if (!a) return <path key={`s${p}-${e.event_id}`} d={`M${b.x + W / 2 + 8},${b.y} L${b.x + W / 2 + 8},${b.y - 10}`} className="sedge missing" markerEnd="url(#sarrow)"><title>prev_state_events {p}: not held by this pane</title></path>;
                                return <path key={`s${p}-${e.event_id}`} d={spline(a, b, W, H, 8)} className="sedge" markerStart="url(#sarrow)" />;
                            }),
                        ];
                    })}
                    {events.map((e) => {
                        const p = layout.pos.get(e.event_id)!;
                        const isState = e.state_key !== undefined;
                        const cls = `node ${isState ? "state" : "msg"} ${layout.current.has(e.event_id) ? "current" : ""} ${layout.heads.includes(e.event_id) ? "head" : ""} ${e.type.includes("commit") ? "commit" : ""} ${e.event_id === selectedId ? "selected" : ""}`;
                        return (
                            <g key={e.event_id} transform={`translate(${p.x},${p.y})`} className={cls} onClick={() => setPinnedId(e.event_id === pinnedId ? undefined : e.event_id)} onMouseEnter={() => setHoverId(e.event_id)} onMouseLeave={() => setHoverId((h) => (h === e.event_id ? undefined : h))}>
                                <rect width={W} height={H} rx={5} />
                                <text x={6} y={13} className="t">{short(e.type)}{e.type === "m.room.member" ? ` ${e.content?.membership ?? ""}` : ""}</text>
                                <text x={W - 5} y={25} textAnchor="end" className="id">{e.event_id.slice(0, 7)}</text>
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
