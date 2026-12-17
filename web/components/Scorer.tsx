"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readResume } from "@/lib/extract";
import { buildReport, loadScans, saveScans, tone, type Scan } from "@/lib/report";
import { guessTitle } from "@/lib/scorer";
import type { ResumeFile } from "@/lib/types";
import ReportView from "./ReportView";

type Mode = "file" | "paste";

export default function Scorer({ storageKey }: { storageKey: string }) {
  const [scans, setScans] = useState<Scan[]>([]);
  const [current, setCurrent] = useState<Scan | null>(null);

  const [mode, setMode] = useState<Mode>("file");
  const [file, setFile] = useState<ResumeFile | null>(null);
  const [pasted, setPasted] = useState("");
  const [posting, setPosting] = useState("");
  const [title, setTitle] = useState("");
  // True once the person types a title, so a later paste doesn't replace it.
  const [titleTyped, setTitleTyped] = useState(false);
  const [company, setCompany] = useState("");
  const [keywords, setKeywords] = useState("");
  const [showKw, setShowKw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setScans(loadScans(storageKey)), [storageKey]);

  const resume: ResumeFile | null =
    mode === "file" ? file : pasted.trim() ? { name: "Pasted text", kind: "paste", text: pasted } : null;
  const ready = Boolean(resume?.text.trim() && posting.trim().length > 40 && title.trim());
  const guessed = !titleTyped && Boolean(title);

  function onKeywords(v: string) {
    setKeywords(v);
    const t = v.match(/^\s*title\s*:\s*(.+)$/im)?.[1].trim();
    if (t && !titleTyped) setTitle(t);
  }

  function onPosting(v: string) {
    setPosting(v);
    if (!titleTyped) setTitle(guessTitle(v));
  }

  const onFile = useCallback(async (f: File | undefined) => {
    if (!f) return;
    setError("");
    if (f.size > 10 * 1024 * 1024) return setError("That file is over 10 MB.");
    setBusy(true);
    try {
      const r = await readResume(f);
      if (!r.text.trim()) setError("No text could be read from that file. If it's a scanned PDF, upload the Word version.");
      setFile(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file couldn't be read.");
    } finally {
      setBusy(false);
    }
  }, []);

  function run() {
    if (!resume || !ready) return;
    const scan: Scan = {
      id: Math.random().toString(36).slice(2, 10),
      at: Date.now(),
      title: title.trim(),
      company: company.trim(),
      posting,
      resume,
      score: 0,
      keywords: keywords.trim() || undefined,
    };
    scan.score = buildReport(scan).result.overall;
    const next = [scan, ...scans.filter((s) => s.id !== scan.id)];
    setScans(next);
    saveScans(storageKey, next);
    setCurrent(scan);
    window.scrollTo({ top: 0 });
  }

  function edit(scan: Scan) {
    setPosting(scan.posting);
    setTitle(scan.title || guessTitle(scan.posting));
    setTitleTyped(Boolean(scan.title));
    setCompany(scan.company);
    setKeywords(scan.keywords ?? "");
    setShowKw(Boolean(scan.keywords));
    if (scan.resume.kind === "paste") {
      setMode("paste");
      setPasted(scan.resume.text);
    } else {
      setMode("file");
      setFile(scan.resume);
    }
    setCurrent(null);
  }

  function reset() {
    setCurrent(null);
    setPosting("");
    setTitle("");
    setTitleTyped(false);
    setCompany("");
    setKeywords("");
    setShowKw(false);
  }

  function remove(id: string) {
    const next = scans.filter((s) => s.id !== id);
    setScans(next);
    saveScans(storageKey, next);
  }

  if (current) {
    return (
      <ReportView
        scan={current}
        onNew={reset}
        onEdit={() => edit(current)}
        history={scans}
        onOpen={(s) => setCurrent(s)}
      />
    );
  }

  return (
    <main className="page rise">
      <div className="intro">
        <h1>How well does your resume fit?</h1>
        <p>Add your resume and the job posting. You&apos;ll get a match score, the skills you have and miss, and fixes to make.</p>
      </div>

      <div className="inputs">
        <section className="card card-pad">
          <div className="field-label">
            <h2>Resume</h2>
            <div className="seg" role="group" aria-label="Resume input">
              <button aria-pressed={mode === "file"} onClick={() => setMode("file")} type="button">Upload</button>
              <button aria-pressed={mode === "paste"} onClick={() => setMode("paste")} type="button">Paste</button>
            </div>
          </div>
          {mode === "file" ? (
            <div
              className={`drop${over ? " over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                onFile(e.dataTransfer.files[0]);
              }}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                className="sr"
                onChange={(e) => {
                  onFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {busy ? (
                <span className="muted" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span className="spinner" /> Reading…
                </span>
              ) : file ? (
                <>
                  <div className="file-chip">
                    <span className="file-badge">{file.kind}</span>
                    <span className="name">{file.name}</span>
                  </div>
                  <span className="muted num">{file.text.split(/\s+/).filter(Boolean).length} words read</span>
                  <button className="btn small" type="button" onClick={() => inputRef.current?.click()}>Choose another</button>
                </>
              ) : (
                <>
                  <UploadIcon />
                  <strong>Drop your resume here</strong>
                  <span className="muted">Word (.docx) gives the fullest formatting check. PDF and text work too.</span>
                  <button className="btn small" type="button" onClick={() => inputRef.current?.click()}>Choose file</button>
                </>
              )}
            </div>
          ) : (
            <textarea
              className="area"
              placeholder="Paste your resume text"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              aria-label="Resume text"
            />
          )}
        </section>

        <section className="card card-pad">
          <div className="field-label">
            <h2>Job posting</h2>
            <span className="muted num" style={{ fontSize: 13 }}>{posting.trim() ? `${posting.trim().split(/\s+/).length} words` : ""}</span>
          </div>
          <textarea
            className="area"
            style={{ height: 286 }}
            placeholder="Paste the full job description"
            value={posting}
            onChange={(e) => onPosting(e.target.value)}
            aria-label="Job posting"
          />
          <div className="row2">
            <input
              className="text"
              placeholder="Job title (needed)"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleTyped(true);
              }}
              aria-label="Job title"
              required
            />
            <input className="text" placeholder="Company (optional)" value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Company" />
          </div>
          {posting.trim().length > 40 && (
            <p className="muted" style={{ fontSize: 12.5, margin: "6px 2px 0" }}>
              {!title.trim()
                ? "Type the job title. The title check looks for it on your resume."
                : guessed
                  ? "Title read from the posting. Check it before you scan."
                  : ""}
            </p>
          )}
          {showKw ? (
            <textarea
              className="area kw"
              placeholder={"Keyword list (optional)\nTitle: Senior Software Developer\nRequired hard: C#, ASP.NET Core, SQL Server\nPreferred hard: Kubernetes\nRequired soft: communication"}
              value={keywords}
              onChange={(e) => onKeywords(e.target.value)}
              aria-label="Keyword list"
            />
          ) : (
            <button className="btn ghost small kw-open" type="button" onClick={() => setShowKw(true)}>+ Add a keyword list</button>
          )}
        </section>
      </div>

      <div className="actions">
        <button className="btn primary" disabled={!ready || busy} onClick={run} type="button">
          Score my resume
        </button>
        {error ? <span className="err">{error}</span> : (
          <span className="privacy">
            <LockIcon /> Read in your browser. Nothing is uploaded.
          </span>
        )}
      </div>

      {scans.length > 0 && (
        <div className="history">
          <h3>Recent scans</h3>
          <div className="hist-list">
            {scans.map((s) => (
              <HistoryItem key={s.id} scan={s} onOpen={() => setCurrent(s)} onRemove={() => remove(s.id)} />
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

function HistoryItem({ scan, onOpen, onRemove }: { scan: Scan; onOpen: () => void; onRemove: () => void }) {
  const label = useMemo(() => scan.title || guessTitle(scan.posting) || buildTitle(scan.posting), [scan]);
  return (
    <div style={{ position: "relative" }}>
      <button className="hist-item" style={{ width: "100%", paddingRight: 38 }} onClick={onOpen} type="button">
        <span className={`pill num tone-${tone(scan.score)}`}>{scan.score}</span>
        <span style={{ minWidth: 0 }}>
          <div className="t">{label}</div>
          <div className="s">
            {scan.company ? `${scan.company} · ` : ""}
            {new Date(scan.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          </div>
        </span>
      </button>
      <button
        className="btn ghost small"
        style={{ position: "absolute", top: 6, right: 6, width: 28, padding: 0 }}
        onClick={onRemove}
        aria-label="Remove scan"
        type="button"
      >
        ×
      </button>
    </div>
  );
}

function buildTitle(posting: string) {
  const first = posting.split("\n").map((l) => l.trim()).find(Boolean) ?? "Untitled";
  return first.length > 60 ? first.slice(0, 57) + "…" : first;
}

function UploadIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 16V4m0 0-4 4m4-4 4 4" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
