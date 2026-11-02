import { useMemo, useState } from "react";
import { Resizable } from "re-resizable";
import { Json } from "./Json";
import { Arrowheads, spline } from "./DagViz";
import type { TapEvent } from "./types";

const W = 150;
const H = 34;
const GX = 16;
const GY = 30;

interface Report {
    id: string;
    base: string;
    resolves: string[];
    by: string;
    accepted?: boolean;
    index?: number;
    canonical?: string;
    req: TapEvent;
    res?: TapEvent;
}

interface Ruling { index: number; canonical: string; commits: string[] }

/**
 * The arbiter's ledger, rebuilt from the commit reports and rulings that
 * crossed the wire: what each member claimed to build on, and which
 * extremity the arbiter sequenced as canonical.
 */
export function ArbiterViz({ server, events, roomId }: { server: string; events: TapEvent[]; roomId?: string }) {
    const [pinned, setPinned] = useState<string>();
    const [hover, setHover] = useState<string>();
    const { reports, rulings, head, room } = useMemo(() => {
        const byReqId = new Map(events.filter((e) => e.kind === "res").map((e) => [e.reqId, e]));
        const reports = new Map<string, Report>();
        const rulings = new Map<number, Ruling>();
        const isReport = (e: TapEvent) => e.kind === "req" && !!e.path?.includes("fermion.v1/rooms/") && e.path.endsWith("/commits");
        // One room at a time: the pane's, else the one reported most recently.
        const room = roomId ?? decodeURIComponent(events.filter(isReport).at(-1)?.path?.match(/rooms\/([^/]+)\/commits/)?.[1] ?? "");
        for (const e of events) {
            if (!isReport(e) || !e.path?.includes(encodeURIComponent(room)) && !e.path?.includes(room)) continue;
            let body: { arbiter?: string; base?: string; epoch?: string; resolves?: string[] } = {};
            try { body = JSON.parse(e.body ?? ""); } catch {
                // A vanilla report carries the commit blob, which the tap clips.
                const f = (k: string) => e.body?.match(new RegExp(`"${k}":"([^"]*)"`))?.[1];
                body = { arbiter: f("arbiter"), base: f("base"), epoch: f("epoch") };
            }
            const id = body.epoch;
            if (body.arbiter !== server || !id || reports.has(id)) continue;
            const res = byReqId.get(e.id);
            // Accepted: a ruling; refused: the tip the commit should have built on.
            let answer: { tip?: string | null; ruling?: Ruling } = {};
            try { answer = JSON.parse(res?.body ?? ""); } catch { /* no answer yet */ }
            if (answer.ruling) rulings.set(answer.ruling.index, answer.ruling);
            const accepted = answer.ruling ? true : "tip" in answer ? false : undefined;
            reports.set(id, { id, base: body.base ?? "", resolves: body.resolves ?? [], by: e.from, accepted, index: answer.ruling?.index, canonical: answer.ruling?.canonical ?? answer.tip ?? undefined, req: e, res });
        }
        const head = [...rulings.values()].sort((a, b) => b.index - a.index)[0]?.canonical;
        return { reports: [...reports.values()], rulings: [...rulings.values()].sort((a, b) => a.index - b.index), head, room };
    }, [events, server, roomId]);

    const layout = useMemo(() => {
        const byId = new Map(reports.map((r) => [r.id, r]));
        const depth = new Map<string, number>();
        const d = (id: string, seen = new Set<string>()): number => {
            if (depth.has(id)) return depth.get(id)!;
            const r = byId.get(id);
            if (!r || seen.has(id)) return 0;
            seen.add(id);
            const parents = [r.base, ...r.resolves].filter((p) => byId.has(p));
            const v = parents.length ? 1 + Math.max(...parents.map((p) => d(p, seen))) : 1;
            depth.set(id, v);
            return v;
        };
        for (const r of reports) d(r.id);
        const layers = new Map<number, Report[]>();
        for (const r of reports) {
            const k = depth.get(r.id) ?? 1;
            if (!layers.has(k)) layers.set(k, []);
            layers.get(k)!.push(r);
        }
        const pos = new Map<string, { x: number; y: number }>();
        let maxCols = 1;
        // Genesis: the room id every first commit builds on.
        const genesis = reports.find((r) => !byId.has(r.base))?.base;
        if (genesis) pos.set(genesis, { x: GX, y: GY });
        for (const [k, rs] of layers) {
            rs.sort((a, b) => (a.accepted === b.accepted ? a.req.id - b.req.id : a.accepted ? -1 : 1));
            maxCols = Math.max(maxCols, rs.length);
            rs.forEach((r, i) => pos.set(r.id, { x: i * (W + GX) + GX, y: k * (H + GY) + GY }));
        }
        return { pos, genesis, layers: layers.size + 1, maxCols };
    }, [reports]);

    if (reports.length === 0) return <div className="empty">no commits reported to {server} yet</div>;
    const selectedId = pinned ?? hover;
    const selected = reports.find((r) => r.id === selectedId);
    const width = layout.maxCols * (W + GX) + GX;
    const height = layout.layers * (H + GY) + GY;
    const who = (s: string) => s.replace(/^@/, "").split(":")[0];
    return (
        <div className="dagwrap">
            <div className="dagmain">
                <div className="caption">
                    {server} arbitrates {room.slice(0, 9)}: {reports.length} commit{reports.length === 1 ? "" : "s"} reported, {rulings.length} ruling{rulings.length === 1 ? "" : "s"}
                    {head ? ` · head ${head.slice(0, 9)}` : ""}
                </div>
                <div className="dagscroll">
                    <svg width={width} height={height}>
                        <Arrowheads />
                        {reports.flatMap((r) =>
                            [r.base, ...r.resolves].map((p, i) => {
                                const a = layout.pos.get(p);
                                const b = layout.pos.get(r.id);
                                if (!a || !b) return null;
                                return <path key={`${p}-${r.id}`} d={spline(a, b, W, H)} className={`edge ${i ? "resolves" : ""}`} markerStart="url(#arrow)" />;
                            }),
                        )}
                        {layout.genesis && (
                            <g transform={`translate(${GX},${GY})`} className="node ruling genesis">
                                <rect width={W} height={H} rx={5} />
                                <text x={6} y={13} className="t">{layout.genesis.startsWith("!") ? "genesis" : "earlier commit (not seen)"}</text>
                                <text x={6} y={26} className="s">{layout.genesis.slice(0, 9)}</text>
                            </g>
                        )}
                        {reports.map((r) => {
                            const p = layout.pos.get(r.id)!;
                            const status = r.accepted === undefined ? "unanswered" : r.accepted ? "accepted" : "rejected";
                            return (
                                <g
                                    key={r.id}
                                    transform={`translate(${p.x},${p.y})`}
                                    className={`node ruling ${status} ${r.id === head ? "head" : ""} ${r.id === selectedId ? "selected" : ""}`}
                                    onClick={() => setPinned(r.id === pinned ? undefined : r.id)}
                                    onMouseEnter={() => setHover(r.id)}
                                    onMouseLeave={() => setHover((h) => (h === r.id ? undefined : h))}
                                >
                                    <rect width={W} height={H} rx={5} />
                                    <text x={6} y={13} className="t">{r.id.slice(0, 9)} · by {who(r.by)}</text>
                                    <text x={6} y={26} className="s">
                                        {status}{r.index !== undefined ? ` · ruling #${r.index}` : ""}{r.accepted === false && r.canonical ? ` · lost to ${r.canonical.slice(0, 9)}` : ""}
                                    </text>
                                </g>
                            );
                        })}
                    </svg>
                </div>
                <div className="caption">each box is a commit as reported to the arbiter; it must build on the arbiter's head (or resolve a fork the head is on) to be accepted, and the ruling it gets names the canonical extremity everyone else merges onto</div>
            </div>
            {selected && (
                <Resizable className="detail" defaultSize={{ width: 340, height: "100%" }} minWidth={200} enable={{ left: true }}>
                    <div className="hop">
                        <div className="caption">report {selected.id.slice(0, 9)} · {pinned ? "click again to close" : "hovering; click to pin"}</div>
                        <Json text={selected.req.body ?? ""} />
                        <div className="caption">{selected.res ? `${selected.res.status} answer` : "no answer yet"}</div>
                        {selected.res?.body && <Json text={selected.res.body} />}
                    </div>
                </Resizable>
            )}
        </div>
    );
}
