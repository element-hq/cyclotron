import { useEffect, useMemo, useRef, useState } from "react";
import { Resizable } from "re-resizable";
import { Json, hl } from "./Json";
import type { TapEvent } from "./types";

const ROW = 22;
const LANE_W = 170;
const TOP = 28;

/** A live sequence diagram of the tap's events, one row per hop; clicking a row opens it beside. */
/** A body's size, short. */
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} kB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function SeqDiagram({ events, showQuiet, lanes, partitioned = [], q = "" }: { events: TapEvent[]; showQuiet: boolean; lanes: string[]; partitioned?: string[]; q?: string }) {
    // A filter keeps the hops whose text (line, headers, body, pdus) has
    // `q`, and the other half of each such exchange.
    const rows = useMemo(() => {
        const shown = events.filter((e) => showQuiet || !e.quiet);
        if (!q) return shown;
        const needle = q.toLowerCase();
        const hit = new Set(events.filter((e) => JSON.stringify(e).toLowerCase().includes(needle)).map((e) => e.id));
        const resOf = new Map(events.filter((e) => e.kind === "res" && e.reqId !== undefined).map((e) => [e.reqId!, e.id]));
        return shown.filter((e) => hit.has(e.id) || (e.reqId !== undefined && hit.has(e.reqId)) || hit.has(resOf.get(e.id) ?? -1));
    }, [events, showQuiet, q]);
    // Hovering previews a hop in the panel; clicking pins it until clicked again.
    const [pinnedId, setPinnedId] = useState<number>();
    const [hoverId, setHoverId] = useState<number>();
    const selectedId = pinnedId ?? hoverId;
    const scroller = useRef<HTMLDivElement>(null);
    const [follow, setFollow] = useState(true);
    useEffect(() => {
        const el = scroller.current;
        if (el && follow) el.scrollTop = el.scrollHeight;
    }, [rows.length, follow]);

    const x = (lane: string) => {
        const i = lanes.indexOf(lane);
        return (i < 0 ? lanes.length : i) * LANE_W + LANE_W / 2;
    };
    const width = (lanes.length + 1) * LANE_W;
    const height = TOP + rows.length * ROW + 10;
    const t0 = rows[0]?.t ?? 0;
    const selected = events.find((e) => e.id === selectedId);
    // A request and its response are shown together whichever was clicked.
    const pair = selected && (selected.kind === "req"
        ? { req: selected, res: events.find((e) => e.kind === "res" && e.reqId === selected.id) }
        : { req: events.find((e) => e.id === selected.reqId), res: selected });
    const related = new Set([pair?.req?.id, pair?.res?.id]);
    const detail = useRef<HTMLDivElement>(null);
    useEffect(() => {
        detail.current?.querySelector("mark")?.scrollIntoView({ block: "center" });
    }, [q, pair?.req?.id, pair?.res?.id]);

    return (
        <div className="seqwrap">
            <div className="seqdiagram">
                <svg className="seqhead" width={width} height={TOP}>
                    {lanes.map((l) => (
                        <g key={l} transform={`translate(${x(l)},0)`}>
                            <rect x={-LANE_W / 2 + 8} y={3} width={LANE_W - 16} height={20} rx={4} className={`${l.startsWith("synapse") ? "lane server" : "lane client"}${partitioned.includes(l) ? " partitioned" : ""}`} />
                            <text y={17} textAnchor="middle">{l}</text>
                        </g>
                    ))}
                </svg>
                <div
                    className="seqscroll"
                    ref={scroller}
                    // Follow the tail until the user scrolls up; resume once they
                    // reach the bottom again. (A programmatic scroll can land short
                    // of a bottom that grew meanwhile, so only user input unfollows.)
                    onWheel={(e) => { if (e.deltaY < 0) setFollow(false); }}
                    onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) setFollow(true); }}
                >
                    <svg width={width} height={Math.max(height, 40)}>
                        {lanes.map((l) => <line key={l} x1={x(l)} x2={x(l)} y1={0} y2={height} className="lifeline" />)}
                        {rows.map((e, i) => {
                            const y = 14 + i * ROW;
                            const x1 = x(e.from);
                            const x2 = x(e.to);
                            const dir = x2 >= x1 ? 1 : -1;
                            // Centre the label on the arrow unless it would spill
                            // past the arrow's left end; then start it there.
                            const left = Math.min(x1, x2);
                            const spills = (e.label.length + (e.bytes ? 8 : 0)) * 5.6 > Math.abs(x2 - x1) - 8;
                            const mid = spills ? left + 4 : (x1 + x2) / 2;
                            const anchor = spills ? "start" : "middle";
                            const cls = `arrow ${e.kind}${e.status && e.status >= 400 ? " err" : ""}${e.arbiter ? " arbiter" : ""}${related.has(e.id) ? " selected" : ""}`;
                            return (
                                <g key={`${e.id}-${e.t}`} className={cls} onClick={() => setPinnedId(e.id === pinnedId ? undefined : e.id)} onMouseEnter={() => setHoverId(e.id)} onMouseLeave={() => setHoverId((h) => (h === e.id ? undefined : h))}>
                                    <rect x={0} y={y - 10} width={width} height={ROW} className="rowbg" />
                                    <text x={4} y={y + 4} className="ts">+{((e.t - t0) / 1000).toFixed(2)}s</text>
                                    {x1 === x2 ? (
                                        <path d={`M${x1},${y - 6} h18 v12 h-18`} markerEnd="url(#head)" />
                                    ) : (
                                        <line x1={x1} y1={y} x2={x2 - dir * 6} y2={y} markerEnd="url(#head)" />
                                    )}
                                    <text x={mid} y={y - 3} textAnchor={anchor} className="label">{hl(e.label, q, "tspan")}{e.bytes ? <tspan className="bytes"> {size(e.bytes)}</tspan> : null}</text>
                                </g>
                            );
                        })}
                        <defs>
                            <marker id="head" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                                <path d="M0,0 L8,4 L0,8 z" />
                            </marker>
                        </defs>
                    </svg>
                </div>
            </div>
            <Resizable className="detail" defaultSize={{ width: 480, height: "100%" }} minWidth={240} enable={{ left: true }}>
                {pair ? (
                    <div ref={detail}>
                        {pinnedId === undefined && <div className="caption">hovering; click the hop to pin</div>}
                        <Hop title="request" e={pair.req} q={q} />
                        <Hop title="response" e={pair.res} q={q} />
                    </div>
                ) : (
                    <div className="empty">Hover a hop to see the request and its response here; click to pin it.</div>
                )}
            </Resizable>
        </div>
    );
}

/** One half of an exchange: its line, headers and body, pretty-printed when JSON. */
function Hop({ title, e, q }: { title: string; e?: TapEvent; q?: string }) {
    if (!e) return <div className="hop"><div className="caption">{title}: not yet</div></div>;
    const line = e.kind === "req" ? `${e.method} ${e.path}` : `${e.status}${e.ms !== undefined ? ` in ${e.ms} ms` : ""}`;
    return (
        <div className="hop">
            <div className="caption">{title} · {e.from} → {e.to}</div>
            <pre className="line">{hl(line, q)}</pre>
            {e.headers && Object.keys(e.headers).length > 0 && (
                <pre className="headers">{hl(Object.entries(e.headers).map(([k, v]) => `${k}: ${v}`).join("\n"), q)}</pre>
            )}
            {e.body ? <Json text={e.body} q={q} /> : <pre className="json">(no body)</pre>}
        </div>
    );
}
