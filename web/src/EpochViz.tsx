import { useMemo, useState } from "react";
import { Resizable } from "re-resizable";
import { Json } from "./Json";
import { Arrowheads, spline } from "./DagViz";
import type { Arch, MlsExport, Pdu } from "./types";

const W = 190;
const H = 34;
const GX = 16;
const GY = 30;
const COMMIT = "org.matrix.experimental.fermion.v1.commit";

/** Base64 (standard or url-safe) to hex, as the MLS export names epochs. */
function b64hex(b64: string): string {
    try {
        const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
        let out = "";
        for (let i = 0; i < bin.length; i++) out += bin.charCodeAt(i).toString(16).padStart(2, "0");
        return out;
    } catch {
        return b64;
    }
}

interface EpochNode {
    id: string;
    number?: number;
    author?: string;
    commit?: string;
    parents: string[];
    status: string;
}

/**
 * The DAG of DMLS epochs a client holds: each commit event closes the epoch
 * in its `base` (and any it `resolves`) and starts the one the MLS export
 * says it started.
 */
export function EpochViz({ mls, events, arch }: { mls?: MlsExport; events: Pdu[]; arch: Arch }) {
    const [pinned, setPinned] = useState<string>();
    const [hover, setHover] = useState<string>();
    // A committer named by member key is shown by the address their member event gives (its first locator).
    const who = useMemo(() => {
        const names = new Map<string, string>();
        for (const ev of events) {
            const id = ev.content?.locators?.[0]?.id;
            if (ev.type === "m.room.member" && ev.state_key && typeof id === "string") names.set(ev.state_key, id);
        }
        return (s: string) => names.get(s) ?? s;
    }, [events]);
    const nodes = useMemo(() => {
        if (!mls) return [];
        const e = mls.epochs;
        const byId = new Map<string, EpochNode>();
        const node = (id: string) => {
            let n = byId.get(id);
            if (!n) byId.set(id, (n = { id, parents: [], status: "forgotten" }));
            return n;
        };
        const status = (id: string) =>
            id === e.current ? "current" : e.siblings.includes(id) ? "fork" : e.tainted.includes(id) ? "tainted" : e.past.includes(id) ? "past" : "forgotten";
        for (const id of [e.current, ...e.siblings, ...e.past, ...e.tainted]) node(id).status = status(id);
        // Epochs are named by commit hash (or log entry); the opening event id
        // is what links them to the DAG.
        const startedBy = new Map((e.started ?? []).map((s) => [s.event_id ?? s.name, s]));
        for (const s of e.started ?? []) {
            const n = node(s.epoch);
            n.author = s.author;
            n.commit = s.name;
            n.status = status(s.epoch);
        }
        for (const ev of events) {
            if (ev.type !== COMMIT || !ev.content?.base) continue;
            const started = startedBy.get(ev.event_id);
            const child = started ? node(started.epoch) : node(`after ${ev.event_id.slice(0, 9)}`);
            child.number = ev.content.epoch;
            child.commit = ev.event_id;
            child.author ??= ev.sender;
            child.status = e.refused.includes(ev.event_id) ? "refused" : child.status;
            child.parents = [b64hex(ev.content.base), ...(ev.content.resolves ?? []).map(b64hex)];
            for (const p of child.parents) node(p);
        }
        // A commit from before we joined the group (or whose epoch we
        // retired) names a base we never held. Its number still places it:
        // the only epoch numbered one less is that base, so draw the chain
        // through it instead of a dangling placeholder.
        const byNumber = new Map<number, EpochNode[]>();
        for (const n of byId.values()) if (n.number != null) byNumber.set(n.number, [...(byNumber.get(n.number) ?? []), n]);
        for (const n of byId.values())
            n.parents = n.parents.map((p) => {
                const ph = byId.get(p);
                if (!ph || ph.status !== "forgotten" || ph.commit || n.number == null) return p;
                const cands = byNumber.get(n.number - 1) ?? [];
                if (cands.length !== 1 || cands[0] === n) return p;
                byId.delete(p);
                return cands[0].id;
            });
        // A sequenced room is one chain: epoch N closes N-1, whatever a
        // member that only ever holds the current epoch remembers of the
        // names. Lay it out by number and drop what nothing links to.
        if (mls.vanilla_mls) {
            // The creation epoch was opened by no commit, so nothing numbers
            // it: it is the one below the lowest number we know.
            const nums = [...byId.values()].filter((n) => n.number != null).map((n) => n.number!);
            const unnumbered = [...byId.values()].filter((n) => n.number == null && n.commit);
            if (nums.length && unnumbered.length === 1) unnumbered[0].number = Math.min(...nums) - 1;
            const byNo = new Map([...byId.values()].filter((n) => n.number != null).map((n) => [n.number!, n]));
            for (const n of byId.values()) {
                if (n.number == null) continue;
                const prev = byNo.get(n.number - 1);
                n.parents = prev ? [prev.id] : [];
            }
            const linked = new Set([...byId.values()].flatMap((n) => n.parents));
            for (const [id, n] of byId) if (n.number == null && n.status === "forgotten" && !linked.has(id)) byId.delete(id);
        }
        return [...byId.values()];
    }, [mls, events]);

    const layout = useMemo(() => {
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const depth = new Map<string, number>();
        const d = (id: string, seen = new Set<string>()): number => {
            if (depth.has(id)) return depth.get(id)!;
            const n = byId.get(id);
            if (!n || seen.has(id)) return 0;
            seen.add(id);
            const v = n.parents.length ? 1 + Math.max(...n.parents.map((p) => d(p, seen))) : 0;
            depth.set(id, v);
            return v;
        };
        for (const n of nodes) d(n.id);
        const layers = new Map<number, EpochNode[]>();
        for (const n of nodes) {
            const k = depth.get(n.id) ?? 0;
            if (!layers.has(k)) layers.set(k, []);
            layers.get(k)!.push(n);
        }
        const pos = new Map<string, { x: number; y: number }>();
        let maxCols = 1;
        for (const [k, ns] of layers) {
            ns.sort((a, b) => a.id.localeCompare(b.id));
            maxCols = Math.max(maxCols, ns.length);
            ns.forEach((n, i) => pos.set(n.id, { x: i * (W + GX) + GX, y: k * (H + GY) + GY }));
        }
        return { pos, layers: layers.size, maxCols };
    }, [nodes]);

    if (arch !== "boson" && arch !== "hadron") return <div className="empty">{arch} has no MLS group, so no epochs.</div>;
    if (!mls) return <div className="empty">no MLS group yet</div>;
    const selectedId = pinned ?? hover;
    const selected = nodes.find((n) => n.id === selectedId);
    const width = layout.maxCols * (W + GX) + GX;
    const height = layout.layers * (H + GY) + GY;
    return (
        <div className="dagwrap">
            <div className="dagmain">
                <div className="caption">
                    {nodes.length} epochs · at MLS epoch {mls.epoch} · current {mls.epochs.current.slice(0, 8)}
                    {mls.epochs.siblings.length ? ` · ${mls.epochs.siblings.length} fork${mls.epochs.siblings.length === 1 ? "" : "s"} open` : ""}
                    {mls.epochs.ruling ? ` · ruling #${mls.epochs.ruling[0]} says ${mls.epochs.ruling[1].slice(0, 9)}` : ""}
                </div>
                <div className="dagscroll">
                    <svg width={width} height={height}>
                        <Arrowheads />
                        {nodes.flatMap((n) =>
                            n.parents.map((p) => {
                                const a = layout.pos.get(p);
                                const b = layout.pos.get(n.id);
                                if (!a || !b) return null;
                                return <path key={`${p}-${n.id}`} d={spline(a, b, W, H)} className="edge" markerStart="url(#arrow)" />;
                            }),
                        )}
                        {nodes.map((n) => {
                            const p = layout.pos.get(n.id)!;
                            return (
                                <g
                                    key={n.id}
                                    transform={`translate(${p.x},${p.y})`}
                                    className={`node epoch ${n.status} ${n.commit && n.commit === mls.epochs.ruling?.[1] ? "ruled" : ""} ${n.id === selectedId ? "selected" : ""}`}
                                    onClick={() => setPinned(n.id === pinned ? undefined : n.id)}
                                    onMouseEnter={() => setHover(n.id)}
                                    onMouseLeave={() => setHover((h) => (h === n.id ? undefined : h))}
                                >
                                    <rect width={W} height={H} rx={5} />
                                    <text x={6} y={13} className="t">{n.id.startsWith("after ") ? n.id : n.id.slice(0, 8)}{n.number !== undefined ? ` · epoch ${n.number}` : ""}</text>
                                    <text x={6} y={26} className="s">{n.status}{n.author ? ` · by ${who(n.author)}` : ""}</text>
                                </g>
                            );
                        })}
                    </svg>
                </div>
                <div className="caption">a commit closes its base epoch (and the forks it resolves) and starts the next one; forks are branches, a resolving commit joins them</div>
            </div>
            {selected && (
                <Resizable className="detail" defaultSize={{ width: 340, height: "100%" }} minWidth={200} enable={{ left: true }}>
                    <div className="hop">
                        <div className="caption">epoch {selected.id.slice(0, 8)} · {pinned ? "click again to close" : "hovering; click to pin"}</div>
                        <Json text={JSON.stringify(selected)} />
                    </div>
                </Resizable>
            )}
        </div>
    );
}
