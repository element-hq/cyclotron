import type { Arch, MlsExport } from "./types";

const STEP = 34;
const ROWH = 44;
type Leaf = MlsExport["leaves"][number];
const local = (user: string) => user.replace(/^@/, "").split(":")[0];

/**
 * One ratchet tree (RFC 9420 array representation): leaf i sits at node 2i;
 * the tree is left-balanced with 2^k leaves. Parent nodes are drawn by shape
 * only: the export lists leaves, not which parents are blank.
 */
function Tree({ leaves, label }: { leaves: Leaf[]; label: (l: Leaf) => [string, string?] }) {
    const leafCount = Math.max(1, ...leaves.map((l) => l.index + 1));
    let width = 1;
    while (width < leafCount) width *= 2;
    const n = 2 * width - 1;
    const leafAt = new Map(leaves.map((l) => [2 * l.index, l]));
    const tree = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? leafAt.get(i) ?? null : { kind: "parent" as const }));
    const level = (i: number) => { let k = 0; while ((i >> k) & 1) k++; return k; };
    const maxLevel = Math.max(0, ...tree.map((_, i) => level(i)));
    const x = (i: number) => i * STEP + STEP;
    const y = (i: number) => (maxLevel - level(i)) * ROWH + 24;
    return (
        <svg width={n * STEP + STEP * 2} height={(maxLevel + 1) * ROWH + 40}>
            {tree.map((_, i) => {
                const k = level(i);
                if (k === 0) return null;
                const h = 1 << (k - 1);
                return [i - h, i + h].filter((c) => c < n).map((c) => <line key={`${i}-${c}`} x1={x(i)} y1={y(i)} x2={x(c)} y2={y(c)} className="edge" />);
            })}
            {tree.map((node, i) => {
                const [top, bottom] = node && "user" in node ? label(node) : [];
                return (
                    <g key={i} transform={`translate(${x(i)},${y(i)})`} className={`tnode ${!node ? "blank" : "kind" in node ? "parent" : "leaf"}`}>
                        <circle r={10} />
                        {top && <text y={24} textAnchor="middle" className="s">{top}</text>}
                        {bottom && <text y={36} textAnchor="middle" className="s dim">{bottom}</text>}
                    </g>
                );
            })}
        </svg>
    );
}

function epochLine(mls: MlsExport) {
    const e = mls.epochs;
    return (
        <>
            epoch {mls.epoch} · current {e.current.slice(0, 8)}
            {e.siblings.length ? ` · forks: ${e.siblings.map((s) => s.slice(0, 8)).join(", ")}` : ""}
            {e.past.length ? ` · past: ${e.past.length}` : ""}
            {e.tainted.length ? ` · tainted: ${e.tainted.length}` : ""}
            {e.ruling ? ` · arbiter ruling #${e.ruling[0]} → ${e.ruling[1].slice(0, 12)}` : ""}
        </>
    );
}

/** A group as one client holds it: the current epoch's tree, then the tree of each fork it also holds. */
function Group({ title, mls, label }: { title: string; mls: MlsExport; label: (l: Leaf) => [string, string?] }) {
    return (
        <section>
            <div className="caption"><strong>{title}</strong><br />{epochLine(mls)}</div>
            <div className="trees">
                <Tree leaves={mls.leaves} label={label} />
                {(mls.forks ?? []).map((f) => (
                    <figure key={f.epoch}>
                        <Tree leaves={f.leaves} label={label} />
                        <figcaption className="caption">fork {f.epoch.slice(0, 8)}</figcaption>
                    </figure>
                ))}
            </div>
        </section>
    );
}

/**
 * The MLS groups a client holds. Boson: the room's, a leaf per device.
 * Hadron: the user's device group (a leaf per device), then the room's (a
 * leaf per user, held by all of that user's devices).
 */
export function MlsViz({ mls, devices, arch, user }: { mls?: MlsExport; devices?: MlsExport; arch: Arch; user: string }) {
    if (arch !== "boson" && arch !== "hadron") return <div className="empty">{arch} has no MLS group: the room is encrypted with Megolm.</div>;
    if (!mls && !devices) return <div className="empty">no MLS group yet</div>;
    const hadron = arch === "hadron";
    return (
        <div className={`mlswrap ${hadron ? "pair" : ""}`}>
            {hadron && (devices
                ? <Group title={`${user}'s devices (DMLS, a leaf per device)`} mls={devices} label={(l) => [l.device.slice(0, 10)]} />
                : <div className="caption">no device group yet</div>)}
            {mls
                ? <Group
                    title={hadron ? `the room as ${user} holds it (${mls.vanilla_mls ? "vanilla MLS" : "DMLS"}, a leaf per user)` : "the room"}
                    mls={mls}
                    label={(l) => (l.device === "*" ? [local(l.user)] : [local(l.user), l.device.slice(0, 6)])}
                />
                : <div className="caption">no room group yet</div>}
        </div>
    );
}
