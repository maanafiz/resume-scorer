"use client";

import { Fragment, useMemo } from "react";
import type { SkillRow, Span, TermRow } from "@/lib/scorer";

type Mark = { start: number; end: number; cls: string; title: string };

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
}

export default function Highlight({
  text,
  spans,
  rows,
  terms,
  side,
  aside = [],
}: {
  text: string;
  spans: Span[];
  rows: SkillRow[];
  terms: TermRow[];
  side: "posting" | "resume";
  aside?: [number, number][];
}) {
  const parts = useMemo(() => {
    const status = new Map(rows.map((r) => [r.skill, r.status]));
    const labels = new Map(rows.map((r) => [r.skill, r.label]));
    const marks: Mark[] = spans.map((s) => {
      const st = status.get(s.name);
      const cls = side === "posting" ? `h-${st ?? "match"}` : st ? "h-match" : "h-extra";
      return { start: s.start, end: s.end, cls, title: labels.get(s.name) ?? s.name };
    });
    for (const [a, b] of aside) marks.push({ start: a, end: b, cls: "h-aside", title: "About the company or pay, not checked" });
    const taken = (a: number, b: number) => marks.some((m) => a < m.end && b > m.start);
    for (const t of terms) {
      if (side === "resume" && t.status === "missing") continue;
      const rx = new RegExp(`(?<![\\w])${escapeRe(t.term)}(?![\\w])`, "gi");
      let m: RegExpExecArray | null;
      while ((m = rx.exec(text))) {
        const a = m.index;
        const b = a + m[0].length;
        if (!taken(a, b)) marks.push({ start: a, end: b, cls: t.status === "match" ? "h-match" : "h-missing", title: t.term });
      }
    }
    marks.sort((a, b) => a.start - b.start);
    const out: { text: string; mark?: Mark }[] = [];
    let i = 0;
    for (const m of marks) {
      if (m.start < i) continue;
      if (m.start > i) out.push({ text: text.slice(i, m.start) });
      out.push({ text: text.slice(m.start, m.end), mark: m });
      i = m.end;
    }
    if (i < text.length) out.push({ text: text.slice(i) });
    return out;
  }, [text, spans, rows, terms, side, aside]);

  return (
    <div className="doc">
      {parts.map((p, i) =>
        p.mark ? (
          p.mark.cls === "h-aside" ? (
            <span key={i} className="aside" title={p.mark.title}>
              {p.text}
            </span>
          ) : (
            <mark key={i} className={p.mark.cls} title={p.mark.title}>
              {p.text}
            </mark>
          )
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </div>
  );
}
