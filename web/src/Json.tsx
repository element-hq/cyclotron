import { Fragment, createElement, type ReactNode } from "react";

/** `text` split around case-insensitive matches of `q`, each wrapped in `tag` (mark, or tspan inside SVG). */
export function hl(text: string, q?: string, tag = "mark"): ReactNode[] {
    if (!q) return [text];
    const out: ReactNode[] = [];
    const lower = text.toLowerCase();
    const needle = q.toLowerCase();
    let i = 0;
    for (let j = lower.indexOf(needle, i); j >= 0; j = lower.indexOf(needle, i)) {
        out.push(text.slice(i, j), createElement(tag, { key: j, className: "hl" }, text.slice(j, j + q.length)));
        i = j + q.length;
    }
    out.push(text.slice(i));
    return out;
}

/** Pretty-prints and colours JSON (keys, strings, numbers, literals); other text is shown as is. */
export function Json({ text, q }: { text: string; q?: string }) {
    let pretty = text;
    try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { return <pre className="json">{hl(text, q)}</pre>; }
    const out: ReactNode[] = [];
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|\b(true|false|null)\b/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pretty))) {
        if (m.index > last) out.push(...hl(pretty.slice(last, m.index), q));
        if (m[1] !== undefined) out.push(<span key={m.index} className={m[2] ? "j-key" : "j-str"}>{hl(m[1], q)}</span>, m[2] ?? "");
        else if (m[3] !== undefined) out.push(<span key={m.index} className="j-num">{hl(m[3], q)}</span>);
        else out.push(<span key={m.index} className="j-lit">{hl(m[4], q)}</span>);
        last = m.index + m[0].length;
    }
    out.push(...hl(pretty.slice(last), q));
    return <pre className="json">{out.map((n, i) => <Fragment key={i}>{n}</Fragment>)}</pre>;
}
