"use client";

import { useMemo, useState } from "react";
import { buildReport, tone, type Scan } from "@/lib/report";
import { guessTitle } from "@/lib/scorer";
import type { SkillRow, TermRow } from "@/lib/scorer";
import type { CheckGroup, CheckStatus } from "@/lib/types";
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
    { id: "hard", name: "Hard skills", pct: r.hard, note: hardMissing ? `${hardMissing} missing` : "All found" },
    { id: "soft", name: "Soft skills", pct: r.soft, note: r.softRows.length ? (softMissing ? `${softMissing} missing` : "All found") : "None asked" },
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
              const t = "pct" in n && n.pct !== undefined ? tone(n.pct) : n.issues ? (n.issues > 2 ? "bad" : "warn") : "good";
              return (
                <button key={n.id} onClick={() => go(n.id)} type="button">
                  <span className="n">{n.name}</span>
                  <span className="c num">
                    {"pct" in n && n.pct !== undefined ? `${n.pct}%` : n.issues ? `${n.issues} to fix` : "Looks good"}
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
              <SkillSection
                id="hard"
                title="Hard skills"
                about="Tools, languages and methods named in the posting, and how often each one shows up in your resume. These count most toward the score."
                rows={r.hardRows}
                extra={r.otherTerms}
                onCopy={flash}
              />
              <SkillSection
                id="soft"
                title="Soft skills"
                about="People skills the posting asks for. They count less, but recruiters still scan for them."
                rows={r.softRows}
                onCopy={flash}
              />
              <ChecksSection id="search" title="Searchability" about="What recruiters and applicant tracking systems look for before they read the rest." groups={rep.searchability} />
              <ChecksSection id="tips" title="Recruiter tips" about="What a person notices in the first read." groups={rep.tips} />
              <ChecksSection id="format" title="Formatting" about="How cleanly your file reads in tracking systems." groups={rep.formatting} />
            </div>
          )}
          {tab === "posting" && (
            <section className="card card-pad rise">
              <div className="legend">
                <span><i style={{ background: "var(--good)" }} /> On your resume</span>
                <span><i style={{ background: "var(--bad)" }} /> Missing</span>
                <span><i style={{ background: "var(--warn)" }} /> Related skill found</span>
                {r.setAside.length > 0 && <span><i style={{ background: "var(--ink-3)" }} /> Company, pay or legal text, not checked</span>}
              </div>
              <Highlight text={r.postingText} spans={r.postingSpans} rows={[...r.hardRows, ...r.softRows]} terms={r.otherTerms} side="posting" aside={r.setAside} />
            </section>
          )}
          {tab === "resume" && (
            <section className="card card-pad rise">
              <div className="legend">
                <span><i style={{ background: "var(--good)" }} /> Asked for in the posting</span>
                <span><i style={{ background: "var(--accent)" }} /> Other skills found</span>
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
  if (score >= 80) return "Strong match. Fine-tune the gaps below and apply.";
  if (score >= 65) return "Close. Adding the missing skills you have would lift it.";
  if (score >= 50) return "Partial match. Work on the hard skills first.";
  return "Low match. Check this role fits before tailoring.";
}

type Filter = "all" | "missing" | "found";

function SkillSection({
  id,
  title,
  about,
  rows,
  extra = [],
  onCopy,
}: {
  id: string;
  title: string;
  about: string;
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
      onCopy(`Copied ${missingNames.length} missing ${missingNames.length === 1 ? "skill" : "skills"}`);
    } catch {
      onCopy("Couldn't copy here");
    }
  }

  return (
    <section id={id} className="card card-pad section">
      <div className="sec-head">
        <div>
          <h2>{title}</h2>
          <p>{about}</p>
        </div>
        <div className="sec-tools">
          <div className="chips" role="group" aria-label="Filter">
            {(["all", "missing", "found"] as Filter[]).map((f) => (
              <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)} type="button">
                {f === "all" ? "All" : f === "missing" ? "Missing" : "Found"}
              </button>
            ))}
          </div>
          {missingNames.length > 0 && (
            <button className="btn small" onClick={copy} type="button">
              <CopyIcon /> Copy missing
            </button>
          )}
        </div>
      </div>

      {total === 0 ? (
        <div className="empty">The posting doesn&apos;t name any {title.toLowerCase()}.</div>
      ) : (
        <>
          <div className="stat-row">
            <div className="stat"><div className="v num">{found}<span className="muted" style={{ fontSize: 15 }}> / {total}</span></div><div className="k">found on your resume</div></div>
            <div className="stat"><div className="v num" style={{ color: missingNames.length ? "var(--bad)" : "var(--good)" }}>{missingNames.length}</div><div className="k">missing</div></div>
          </div>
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
                    <td className={`r num ${row.resume ? "" : "count-bad"}`}>{row.resume}</td>
                    <td className="r num">{row.posting}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {shownExtra.length > 0 && (
            <>
              <div className="sub-head">Other words the posting repeats</div>
              <table className="skills">
                <tbody>
                  {shownExtra.map((row) => (
                    <tr key={row.term} className={row.status}>
                      <td><span className="skill-name"><StatusDot status={row.status} />{row.term}</span></td>
                      <td className={`r num ${row.resume ? "" : "count-bad"}`}>{row.resume}</td>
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

function ChecksSection({ id, title, about, groups }: { id: string; title: string; about: string; groups: CheckGroup[] }) {
  return (
    <section id={id} className="card card-pad section">
      <div className="sec-head">
        <div>
          <h2>{title}</h2>
          <p>{about}</p>
        </div>
      </div>
      {groups.map((g) => (
        <div key={g.name} className="group">
          <div>
            <div className="gn">{g.name}</div>
            <div className="ga">{g.about}</div>
          </div>
          <div className="checks">
            {g.items.map((it, i) => (
              <div key={i} className="check">
                <StatusDot status={it.status} />
                <span>{it.text}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function StatusDot({ status }: { status: CheckStatus | "match" | "partial" | "missing" }) {
  const cls =
    status === "ok" || status === "match" ? "s-match" : status === "warn" || status === "partial" ? "s-partial" : status === "fail" || status === "missing" ? "s-missing" : "s-info";
  const label = cls === "s-match" ? "Found" : cls === "s-partial" ? "Partly" : cls === "s-missing" ? "Missing" : "Note";
  return (
    <span className={`dot ${cls}`} role="img" aria-label={label}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {cls === "s-match" && <path d="m3.5 8.5 3 3 6-7" />}
        {cls === "s-partial" && <path d="M8 4v5M8 12h0" />}
        {cls === "s-missing" && <path d="m4.5 4.5 7 7m0-7-7 7" />}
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
