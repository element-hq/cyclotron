import { useEffect, useMemo, useRef, useState } from "react";
import type { TapEvent } from "./types";

const ROW = 22;
const LANE_W = 170;
const TOP = 28;

/** A live UML-ish sequence diagram of the tap's events, one row per hop. */
export function SeqDiagram({ events, showQuiet, lanes }: { events: TapEvent[]; showQuiet: boolean; lanes: string[] }) {
    const rows = useMemo(() => events.filter((e) => showQuiet || !e.quiet), [events, showQuiet]);
    const [hover, setHover] = useState<TapEvent>();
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

    return (
        <div className="seqwrap">
            <svg className="seqhead" width={width} height={TOP}>
                {lanes.map((l) => (
                    <g key={l} transform={`translate(${x(l)},0)`}>
                        <rect x={-LANE_W / 2 + 8} y={3} width={LANE_W - 16} height={20} rx={4} className={l.startsWith("synapse") ? "lane server" : "lane client"} />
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
                        const mid = (x1 + x2) / 2;
                        const cls = `arrow ${e.kind}${e.status && e.status >= 400 ? " err" : ""}${e.arbiter ? " arbiter" : ""}`;
                        return (
                            <g key={e.id} className={cls} onMouseEnter={() => setHover(e)} onMouseLeave={() => setHover(undefined)}>
                                <rect x={0} y={y - 10} width={width} height={ROW} className="rowbg" />
                                <text x={4} y={y + 4} className="ts">+{((e.t - t0) / 1000).toFixed(2)}s</text>
                                {x1 === x2 ? (
                                    <path d={`M${x1},${y - 6} h18 v12 h-18`} markerEnd="url(#head)" />
                                ) : (
                                    <line x1={x1} y1={y} x2={x2 - dir * 6} y2={y} markerEnd="url(#head)" />
                                )}
                                <text x={mid} y={y - 3} textAnchor="middle" className="label">{e.label}</text>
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
            {hover && (
                <pre className="tip">
                    {`${hover.method ?? ""} ${hover.path ?? ""} ${hover.status ?? ""}\n${hover.from} → ${hover.to}\n`}
                    {hover.pdus?.length ? hover.pdus.map((p) => `${p.type}${p.state_key !== undefined ? ` (${p.state_key})` : ""} ${p.event_id} ← ${p.prev_events.join(", ")}`).join("\n") : ""}
                    {hover.detail ? `\n${JSON.stringify(hover.detail, null, 1).slice(0, 600)}` : ""}
                </pre>
            )}
        </div>
    );
}
