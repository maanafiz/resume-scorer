import { analyse, type ScoreResult } from "./scorer";
import { formatting, issueCount, recruiterTips, searchability } from "./checks";
import type { CheckGroup, ResumeFile } from "./types";
import { parseKeywords } from "./keywords";

export interface Scan {
  id: string;
  at: number;
  title: string;
  company: string;
  posting: string;
  resume: ResumeFile;
  score: number;
  /** The keyword list pasted for this posting, if any. */
  keywords?: string;
}

export interface Report {
  result: ScoreResult;
  searchability: CheckGroup[];
  tips: CheckGroup[];
  formatting: CheckGroup[];
  issues: { searchability: number; tips: number; formatting: number };
}

export function buildReport(scan: Pick<Scan, "resume" | "posting" | "title"> & { company?: string; keywords?: string }): Report {
  const list = scan.keywords?.trim() ? parseKeywords(scan.keywords) : undefined;
  const result = analyse(scan.resume.text, scan.posting, scan.title || undefined, scan.company || undefined, list);
  const s = searchability(scan.resume, result.title, scan.posting);
  const t = recruiterTips(scan.resume.text, scan.posting, result.title);
  const f = formatting(scan.resume);
  return {
    result,
    searchability: s,
    tips: t,
    formatting: f,
    issues: { searchability: issueCount(s), tips: issueCount(t), formatting: issueCount(f) },
  };
}

const MAX = 25;

export function loadScans(key: string): Scan[] {
  try {
    const raw = localStorage.getItem(`rs:scans:${key}`);
    return raw ? (JSON.parse(raw) as Scan[]) : [];
  } catch {
    return [];
  }
}

export function saveScans(key: string, scans: Scan[]) {
  const list = scans.slice(0, MAX);
  for (let n = list.length; n > 0; n--) {
    try {
      localStorage.setItem(`rs:scans:${key}`, JSON.stringify(list.slice(0, n)));
      return;
    } catch {
      /* storage full: keep fewer */
    }
  }
}

/** Colour for a score. Low scores are grey, not red: a low match is a fact
 * about one posting, not an error. */
export function tone(score: number) {
  return score >= 80 ? "good" : score >= 60 ? "warn" : "low";
}
