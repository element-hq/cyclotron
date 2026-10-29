import { Fragment, type ReactNode } from "react";

/** Pretty-prints and colours JSON (keys, strings, numbers, literals); other text is shown as is. */
export function Json({ text }: { text: string }) {
    let pretty = text;
    try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { return <pre className="body">{text}</pre>; }
    const out: ReactNode[] = [];
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|\b(true|false|null)\b/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pretty))) {
        if (m.index > last) out.push(pretty.slice(last, m.index));
        if (m[1] !== undefined) out.push(<span key={m.index} className={m[2] ? "j-key" : "j-str"}>{m[1]}</span>, m[2] ?? "");
        else if (m[3] !== undefined) out.push(<span key={m.index} className="j-num">{m[3]}</span>);
        else out.push(<span key={m.index} className="j-lit">{m[4]}</span>);
        last = m.index + m[0].length;
    }
    out.push(pretty.slice(last));
    return <pre className="body">{out.map((n, i) => <Fragment key={i}>{n}</Fragment>)}</pre>;
}
