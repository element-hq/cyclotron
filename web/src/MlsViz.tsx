import type { Arch, MlsExport } from "./types";

const STEP = 34;
const ROWH = 44;

/** The MLS ratchet tree (RFC 9420 array representation) and the epochs a client holds. */
export function MlsViz({ mls, arch }: { mls?: MlsExport; arch: Arch }) {
    if (arch !== "boson") return <div className="empty">{arch} has no MLS group: the room is encrypted with Megolm.</div>;
    if (!mls) return <div className="empty">no MLS group yet</div>;
    // RFC 9420 array representation: leaf i sits at node 2i; the tree is
    // left-balanced with 2^k leaves. Parent nodes are drawn by shape only:
    // the export lists leaves, not which parents are blank.
    const leafCount = Math.max(1, ...mls.leaves.map((l) => l.index + 1));
    let width = 1;
    while (width < leafCount) width *= 2;
    const n = 2 * width - 1;
    const leafAt = new Map(mls.leaves.map((l) => [2 * l.index, l]));
    const tree = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? leafAt.get(i) ?? null : { kind: "parent" as const }));
    const level = (i: number) => { let k = 0; while ((i >> k) & 1) k++; return k; };
    const maxLevel = Math.max(0, ...tree.map((_, i) => level(i)));
    const x = (i: number) => i * STEP + STEP;
    const y = (i: number) => (maxLevel - level(i)) * ROWH + 24;
    const e = mls.epochs;
    return (
        <div className="mlswrap">
            <div className="caption">
                epoch {mls.epoch} · current {e.current.slice(0, 8)}
                {e.siblings.length ? ` · forks: ${e.siblings.map((s) => s.slice(0, 8)).join(", ")}` : ""}
                {e.past.length ? ` · past: ${e.past.length}` : ""}
                {e.tainted.length ? ` · tainted: ${e.tainted.length}` : ""}
                {e.ruling ? ` · arbiter ruling #${e.ruling[0]} → ${e.ruling[1].slice(0, 12)}` : ""}
            </div>
            <div className="dagscroll">
                <svg width={n * STEP + STEP * 2} height={(maxLevel + 1) * ROWH + 40}>
                    {tree.map((_, i) => {
                        const k = level(i);
                        if (k === 0) return null;
                        const h = 1 << (k - 1);
                        return [i - h, i + h].filter((c) => c < n).map((c) => <line key={`${i}-${c}`} x1={x(i)} y1={y(i)} x2={x(c)} y2={y(c)} className="edge" />);
                    })}
                    {tree.map((node, i) => (
                        <g key={i} transform={`translate(${x(i)},${y(i)})`} className={`tnode ${!node ? "blank" : "kind" in node ? "parent" : "leaf"}`}>
                            <circle r={10} />
                            {node && "user" in node && (
                                <>
                                    <text y={24} textAnchor="middle" className="s">{node.user.replace(/^@/, "").split(":")[0]}</text>
                                    <text y={36} textAnchor="middle" className="s dim">{node.device.slice(0, 6)}</text>
                                </>
                            )}
                        </g>
                    ))}
                </svg>
            </div>
        </div>
    );
}
