"use client";

import { useMemo, useState } from "react";
import { buildReport, tone, type Scan } from "@/lib/report";
import { guessTitle } from "@/lib/scorer";
import type { SkillRow, TermRow } from "@/lib/scorer";
import type { CheckGroup, CheckStatus } from "@/lib/types";
import type { Report } from "@/lib/report";
import ScoreRing from "./ScoreRing";
import Highlight from "./Highlight";

type Tab = "report" | "posting" | "resume";

export default function ReportView({
  scan,
  onNew,
  onEdit,
  history,
  onOpen,
}: {
  scan: Scan;
  onNew: () => void;
  onEdit: () => void;
  history: Scan[];
  onOpen: (s: Scan) => void;
}) {
  const rep = useMemo(() => buildReport(scan), [scan]);
  const r = rep.result;
  const [tab, setTab] = useState<Tab>("report");
  const [toast, setToast] = useState("");

  const hardMissing = r.hardRows.filter((x) => x.status === "missing").length + r.otherTerms.filter((x) => x.status === "missing").length;
  const softMissing = r.softRows.filter((x) => x.status === "missing").length;

  const nav = [
    { id: "hard", name: "Hard skills", pct: r.hard, note: hardMissing ? `${hardMissing} to add` : "All on your resume" },
    { id: "soft", name: "Soft skills", pct: r.soft, note: r.softRows.length ? (softMissing ? `${softMissing} to add` : "All on your resume") : "None asked" },
    { id: "search", name: "Searchability", issues: rep.issues.searchability },
    { id: "tips", name: "Recruiter tips", issues: rep.issues.tips },
    { id: "format", name: "Formatting", issues: rep.issues.formatting },
  ];

  function go(id: string) {
    setTab("report");
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 1800);
  }

  const heading = scan.title || r.title || "Job posting";
  const others = history.filter((h) => h.id !== scan.id).slice(0, 5);

  return (
    <main className="page">
      <div className="report">
        <aside className="side">
          <div className="card ring-wrap rise">
            <ScoreRing value={r.overall} />
            <div className="verdict">{verdict(r.overall)}</div>
          </div>
          <nav className="card nav" aria-label="Report sections">
            {nav.map((n) => {
              const pct = "pct" in n && n.pct !== undefined ? n.pct : Math.max(0, 100 - (n.issues ?? 0) * 20);
              const t = "pct" in n && n.pct !== undefined ? tone(n.pct) : n.issues ? "warn" : "good";
              return (
                <button key={n.id} onClick={() => go(n.id)} type="button">
                  <span className="n">{n.name}</span>
                  <span className="c num">
                    {"pct" in n && n.pct !== undefined ? `${n.pct}%` : n.issues ? `${n.issues} to fix` : "All good"}
                  </span>
                  <span className="bar" aria-hidden>
                    <i style={{ width: `${pct}%`, background: `var(--${t})` }} />
                  </span>
                  {"note" in n && n.note ? <span className="c" style={{ gridColumn: "1 / -1", marginTop: -2 }}>{n.note}</span> : null}
                </button>
              );
            })}
          </nav>
          <div className="side-actions">
            <button className="btn primary small" onClick={onNew} type="button">New scan</button>
            <button className="btn small" onClick={onEdit} type="button">Edit inputs</button>
          </div>
          {others.length > 0 && (
            <div className="card nav">
              <div className="c" style={{ padding: "6px 12px 4px", fontSize: 12, textTransform: "uppercase", letterSpacing: ".06em" }}>Recent</div>
              {others.map((h) => (
                <button key={h.id} onClick={() => onOpen(h)} type="button" style={{ gridTemplateColumns: "1fr auto" }}>
                  <span className="c" style={{ color: "var(--ink-2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {h.title || guessTitle(h.posting) || h.posting.split("\n").find((l) => l.trim())?.trim().slice(0, 40)}
                  </span>
                  <span className={`c num`} style={{ fontWeight: 650, color: `var(--${tone(h.score)})` }}>{h.score}</span>
                </button>
              ))}
            </div>
          )}
        </aside>

        <div className="main">
          <div className="job-head">
            <div>
              <h1>{heading}</h1>
              <div className="sub">
                {scan.company ? `${scan.company} · ` : ""}
                {scan.resume.name}
              </div>
            </div>
            <div className="tabs" role="tablist">
              {(["report", "posting", "resume"] as Tab[]).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} type="button">
                  {t === "report" ? "Report" : t === "posting" ? "Job posting" : "Resume"}
                </button>
              ))}
            </div>
          </div>

          {tab === "report" && (
            <div className="rise">
              <NextSteps rep={rep} keywordList={Boolean(scan.keywords)} onCopy={flash} />
              <SkillSection id="hard" title="Hard skills" rows={r.hardRows} extra={r.otherTerms} onCopy={flash} />
              <SkillSection id="soft" title="Soft skills" rows={r.softRows} onCopy={flash} />
              <ChecksSection id="search" title="Searchability" groups={rep.searchability} />
              <ChecksSection id="tips" title="Recruiter tips" groups={rep.tips} />
              <ChecksSection id="format" title="Formatting" groups={rep.formatting} />
            </div>
          )}
          {tab === "posting" && (
            <section className="card card-pad rise">
              <div className="legend">
                <span><i style={{ background: "var(--good)" }} /> On your resume</span>
                <span><i style={{ background: "var(--warn)" }} /> Not on your resume</span>
                <span><i style={{ background: "var(--accent)" }} /> Close match on your resume</span>
                {r.setAside.length > 0 && <span><i style={{ background: "var(--ink-3)" }} /> About the employer, skipped</span>}
              </div>
              <Highlight text={r.postingText} spans={r.postingSpans} rows={[...r.hardRows, ...r.softRows]} terms={r.otherTerms} side="posting" aside={r.setAside} />
            </section>
          )}
          {tab === "resume" && (
            <section className="card card-pad rise">
              <div className="legend">
                <span><i style={{ background: "var(--good)" }} /> Asked for in the posting</span>
                <span><i style={{ background: "var(--accent)" }} /> Other skills</span>
              </div>
              <Highlight text={r.resumeText} spans={r.resumeSpans} rows={[...r.hardRows, ...r.softRows]} terms={r.otherTerms} side="resume" />
            </section>
          )}
        </div>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

function verdict(score: number) {
  if (score >= 80) return "Strong match";
  if (score >= 65) return "Good match, with a few gaps";
  if (score >= 50) return "Fair match";
  return "Low match for this posting";
}

/** The few changes that would move the score most, in plain words. */
function NextSteps({ rep, keywordList, onCopy }: { rep: Report; keywordList: boolean; onCopy: (msg: string) => void }) {
  const r = rep.result;
  const byWeight = (a: SkillRow, b: SkillRow) => Number(b.need === "required") - Number(a.need === "required") || b.posting - a.posting;
  const hard = [...r.hardRows.filter((x) => x.status === "missing").sort(byWeight).map((x) => x.label), ...r.otherTerms.filter((x) => x.status === "missing").map((x) => x.term)];
  const soft = r.softRows.filter((x) => x.status === "missing").sort(byWeight).map((x) => x.label);
  const title = rep.searchability.find((g) => g.name === "Job title match")?.items[0];
  const fails = [...rep.searchability, ...rep.tips]
    .filter((g) => g.name !== "Job title match")
    .flatMap((g) => g.items)
    .filter((it) => it.status === "fail")
    .slice(0, 2);

  const list = (names: string[], max: number) => names.slice(0, max).join(", ") + (names.length > max ? `, and ${names.length - max} more` : "");
  const steps: { text: string; names?: string; copy?: string[] }[] = [];
  if (title && (title.status === "fail" || title.status === "warn"))
    steps.push({ text: title.status === "fail" ? `Use the job title "${r.title}" in your headline or summary.` : `Move "${r.title}" up to your headline or summary.` });
  if (hard.length) steps.push({ text: "Add the hard skills you have:", names: list(hard, 6), copy: hard });
  if (soft.length) steps.push({ text: "Show these in your bullets where true:", names: list(soft, 4), copy: soft });
  for (const f of fails) steps.push({ text: f.text });

  async function copy(names: string[]) {
    try {
      await navigator.clipboard.writeText(names.join(", "));
      onCopy(`Copied ${names.length} ${names.length === 1 ? "skill" : "skills"}`);
    } catch {
      onCopy("Couldn't copy here");
    }
  }

  return (
    <section className="card card-pad next">
      <h2>{steps.length ? "What to fix first" : "Nothing big to fix"}</h2>
      {steps.length ? (
        <ol>
          {steps.slice(0, 5).map((st, i) => (
            <li key={i}>
              <span>
                {st.text} {st.names && <span className="names">{st.names}</span>}
              </span>
              {st.copy ? (
                <button className="btn ghost small" onClick={() => copy(st.copy!)} type="button" aria-label="Copy these skills">
                  <CopyIcon />
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="done">Your resume covers this posting well.</p>
      )}
      {!keywordList && <p className="count-line" style={{ margin: "14px 0 0", fontSize: 13 }}>Only common skills were checked. Add a keyword list to check every skill in this posting.</p>}
    </section>
  );
}

type Filter = "all" | "missing" | "found";

function SkillSection({
  id,
  title,
  rows,
  extra = [],
  onCopy,
}: {
  id: string;
  title: string;
  rows: SkillRow[];
  extra?: TermRow[];
  onCopy: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const found = rows.filter((r) => r.status !== "missing").length + extra.filter((e) => e.status === "match").length;
  const total = rows.length + extra.length;
  const missingNames = [...rows.filter((r) => r.status === "missing").map((r) => r.label), ...extra.filter((e) => e.status === "missing").map((e) => e.term)];
  const keep = (status: string) => filter === "all" || (filter === "missing" ? status === "missing" : status !== "missing");
  const shown = rows.filter((r) => keep(r.status));
  const shownExtra = extra.filter((e) => keep(e.status));

  async function copy() {
    try {
      await navigator.clipboard.writeText(missingNames.join(", "));
      onCopy(`Copied ${missingNames.length} ${missingNames.length === 1 ? "skill" : "skills"}`);
    } catch {
      onCopy("Couldn't copy here");
    }
  }

  return (
    <section id={id} className="card card-pad section">
      <div className="sec-head">
        <h2>{title}</h2>
        <div className="sec-tools">
          <div className="chips" role="group" aria-label="Filter">
            {(["all", "missing", "found"] as Filter[]).map((f) => (
              <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)} type="button">
                {f === "all" ? "All" : f === "missing" ? "To add" : "On resume"}
              </button>
            ))}
          </div>
          {missingNames.length > 0 && (
            <button className="btn small" onClick={copy} type="button">
              <CopyIcon /> Copy list
            </button>
          )}
        </div>
      </div>

      {total === 0 ? (
        <div className="empty">None in this posting.</div>
      ) : (
        <>
          <p className="count-line num">{found} of {total} on your resume</p>
          {shown.length > 0 && (
            <table className="skills">
              <thead>
                <tr><th>Skill</th><th className="r">Resume</th><th className="r">Posting</th></tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.skill} className={row.status}>
                    <td>
                      <span className="skill-name">
                        <StatusDot status={row.status} />
                        <span>
                          {row.label}
                          {row.need ? <span className={`tag ${row.need}`}>{row.need === "required" ? "Required" : "Preferred"}</span> : null}
                          {row.added ? <span className="tag added" title="Counted from your keyword list">Added</span> : null}
                          {row.status === "partial" && row.via ? <div className="via">Related: {row.via}</div> : null}
                        </span>
                      </span>
                    </td>
                    <td className={`r num ${row.resume ? "" : "count-bad"}`}>{row.resume || "–"}</td>
                    <td className="r num">{row.posting}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {shownExtra.length > 0 && (
            <>
              <div className="sub-head">Other terms in the posting</div>
              <table className="skills">
                <tbody>
                  {shownExtra.map((row) => (
                    <tr key={row.term} className={row.status}>
                      <td><span className="skill-name"><StatusDot status={row.status} />{row.term}</span></td>
                      <td className={`r num ${row.resume ? "" : "count-bad"}`}>{row.resume || "–"}</td>
                      <td className="r num">{row.posting}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {shown.length === 0 && shownExtra.length === 0 && <div className="empty">Nothing here.</div>}
        </>
      )}
    </section>
  );
}

function ChecksSection({ id, title, groups }: { id: string; title: string; groups: CheckGroup[] }) {
  const [showAll, setShowAll] = useState(false);
  const items = groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.name })));
  const open = items.filter((it) => it.status === "fail" || it.status === "warn");
  const rest = items.filter((it) => it.status !== "fail" && it.status !== "warn");
  return (
    <section id={id} className="card card-pad section">
      <div className="sec-head">
        <h2>{title}</h2>
      </div>
      <div className="checks">
        {open.length === 0 && <div className="check ok"><StatusDot status="ok" /><span>Nothing to fix here.</span></div>}
        {open.map((it, i) => (
          <div key={i} className="check">
            <StatusDot status={it.status} />
            <span>{it.text}</span>
          </div>
        ))}
        {showAll &&
          rest.map((it, i) => (
            <div key={`r${i}`} className="check ok">
              <StatusDot status={it.status} />
              <span>{it.text}</span>
            </div>
          ))}
      </div>
      {rest.length > 0 && (
        <button className="passed" onClick={() => setShowAll(!showAll)} type="button">
          {showAll ? "Hide checks that passed" : `${rest.length} ${rest.length === 1 ? "check" : "checks"} passed`}
        </button>
      )}
    </section>
  );
}

function StatusDot({ status }: { status: CheckStatus | "match" | "partial" | "missing" }) {
  const cls =
    status === "ok" || status === "match"
      ? "s-match"
      : status === "partial"
        ? "s-partial"
        : status === "missing"
          ? "s-missing"
          : status === "warn" || status === "fail"
            ? "s-fix"
            : "s-info";
  const label = cls === "s-match" ? "On your resume" : cls === "s-partial" ? "Close match" : cls === "s-missing" ? "To add" : cls === "s-fix" ? "To fix" : "Note";
  return (
    <span className={`dot ${cls}`} role="img" aria-label={label}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {cls === "s-match" && <path d="m3.5 8.5 3 3 6-7" />}
        {cls === "s-partial" && <path d="M4 8h8" />}
        {cls === "s-missing" && <path d="M8 4.5v7M4.5 8h7" />}
        {cls === "s-fix" && <path d="M8 4v5M8 12h0" />}
        {cls === "s-info" && <path d="M8 7v5M8 4h0" />}
      </svg>
    </span>
  );
}

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  );
}
