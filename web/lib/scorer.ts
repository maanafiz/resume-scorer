// Port of ../../scorer.py (matching and scoring). Keep the two in step:
// scripts/compare.ts checks that both give the same scores.
import data from "./skills.json";

export type Kind = "hard" | "soft";
export type Status = "match" | "partial" | "missing";

export interface SkillRow {
  skill: string;
  posting: number;
  resume: number;
  status: Status;
  via: string;
  weight: number;
}
export interface TermRow {
  term: string;
  posting: number;
  resume: number;
  status: "match" | "missing";
}
export interface Span {
  start: number;
  end: number;
  name: string;
}
export interface ScoreResult {
  overall: number;
  hard: number;
  soft: number;
  basics: number;
  hardRows: SkillRow[];
  softRows: SkillRow[];
  otherTerms: TermRow[];
  basicsChecks: { check: string; ok: boolean }[];
  title: string;
  postingSpans: Span[];
  resumeSpans: Span[];
  postingText: string;
  resumeText: string;
}

// Settings (tuned against 4 Jobscan scans, Dec 2026). Same as scorer.py.
export const WEIGHT_HARD = 0.7;
export const WEIGHT_SOFT = 0.1;
export const WEIGHT_BASICS = 0.2;
const IMPLIED_CREDIT = 0.0;
const OTHER_TERM_WEIGHT = 0.5;
const COUNT_POWER = 0.5;

interface SkillDef {
  name: string;
  kind: Kind;
  aliases: string[];
  implies: string[];
}
const SKILLS = data.skills as SkillDef[];
const NOT_SKILLS = new Set<string>(data.notSkills);
const INTERCHANGEABLE = data.interchangeable as string[][];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&");

export function normalize(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/\u2019/g, "'")
    .replace(/\u2018/g, "'")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[ \t\u200b]+/g, " ");
}

function aliasPattern(alias: string): string {
  let core: string;
  let tailLetter: boolean;
  if (alias.startsWith("re:")) {
    core = alias.slice(3);
    tailLetter = false;
  } else {
    const parts: string[] = [];
    for (const ch of alias) {
      if (ch === " ") parts.push("[\\s\\-]+");
      else if (ch === "-") parts.push("[\\s\\-]?");
      else if (ch === "/") parts.push("\\s*/\\s*");
      else parts.push(escapeRe(ch));
    }
    core = parts.join("");
    const last = alias[alias.length - 1];
    tailLetter = /\p{L}/u.test(last) && [...alias].length >= 4 && !alias.endsWith("s");
  }
  if (tailLetter) core += "(?:s|es)?";
  return `(?<![a-z0-9])${core}(?![a-z0-9])`;
}

interface Rule {
  rx: RegExp;
  name: string;
}

export class Matcher {
  skills = new Map<string, { kind: Kind; implies: string[] }>();
  rules: Rule[] = [];
  private impliedCache = new Map<string, Set<string>>();

  constructor(skills: SkillDef[] = SKILLS) {
    for (const s of skills) {
      this.skills.set(s.name, { kind: s.kind, implies: s.implies });
      for (const a of s.aliases) {
        const cs = a.startsWith("cs:");
        const raw = cs ? a.slice(3) : a;
        let pat = aliasPattern(cs ? raw : raw.toLowerCase());
        if (cs) pat = pat.replace("(?<![a-z0-9])", "(?<![A-Za-z0-9])").replace("(?![a-z0-9])", "(?![A-Za-z0-9])");
        this.rules.push({ rx: new RegExp(pat, cs ? "g" : "gi"), name: s.name });
      }
    }
  }

  /** Counts per skill, and the matched spans (on the normalized text). */
  find(text: string): { counts: Map<string, number>; spans: Span[] } {
    text = normalize(text);
    const hits: Span[] = [];
    for (const { rx, name } of this.rules) {
      rx.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(text)) !== null) {
        if (m[0].length === 0) {
          rx.lastIndex++;
          continue;
        }
        hits.push({ start: m.index, end: m.index + m[0].length, name });
      }
    }
    // Longest match wins where matches overlap ("SQL Server" beats "SQL").
    hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
    const taken: Span[] = [];
    const counts = new Map<string, number>();
    for (const h of hits) {
      if (taken.some((t) => h.start < t.end && t.start < h.end)) continue;
      taken.push(h);
      counts.set(h.name, (counts.get(h.name) ?? 0) + 1);
    }
    return { counts, spans: taken };
  }

  impliedBy(name: string): Set<string> {
    const cached = this.impliedCache.get(name);
    if (cached) return cached;
    const out = new Set<string>();
    const stack = [...(this.skills.get(name)?.implies ?? [])];
    while (stack.length) {
      const s = stack.pop()!;
      if (out.has(s)) continue;
      out.add(s);
      stack.push(...(this.skills.get(s)?.implies ?? []));
    }
    this.impliedCache.set(name, out);
    return out;
  }
}

const TECH_TOKEN = /(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9.+#\/\-]*[A-Za-z0-9+#](?![A-Za-z0-9])/g;

function stripChars(s: string, chars: string, left: boolean, right: boolean): string {
  let a = 0;
  let b = s.length;
  if (left) while (a < b && chars.includes(s[a])) a++;
  if (right) while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

function looksTechnical(tok: string): boolean {
  if (NOT_SKILLS.has(stripChars(tok.toLowerCase(), ".", true, true)) || tok.length < 2) return false;
  if (/[a-z][A-Z]/.test(tok)) return true;
  if (/^[A-Z][A-Z0-9]{1,6}$/.test(tok)) return true;
  if (/[#+]|\.[a-z]/.test(tok)) return true;
  return false;
}

function otherTerms(posting: string, taken: Span[]) {
  const text = normalize(posting);
  const found = new Map<string, { term: string; count: number }>();
  TECH_TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TECH_TOKEN.exec(text)) !== null) {
    const s = m.index;
    const e = s + m[0].length;
    if (taken.some((t) => s < t.end && t.start < e)) continue;
    const tok = stripChars(m[0], ".-/", false, true);
    if (looksTechnical(tok)) {
      const key = tok.toLowerCase();
      if (!found.has(key)) found.set(key, { term: tok, count: 0 });
      found.get(key)!.count += 1;
    }
  }
  return found;
}

function countTerm(text: string, term: string): number {
  const rx = new RegExp("(?<![A-Za-z0-9])" + escapeRe(term) + "(?![A-Za-z0-9])", "gi");
  return (normalize(text).match(rx) ?? []).length;
}

function importance(freq: number): number {
  return 1 + 0.5 * Math.min(freq - 1, 2);
}

function scoreBucket(p: Map<string, number>, r: Map<string, number>, matcher: Matcher, kind: Kind) {
  const rows: SkillRow[] = [];
  const resumeImplies = new Map<string, string>();
  for (const name of r.keys()) {
    for (const imp of matcher.impliedBy(name)) if (!resumeImplies.has(imp)) resumeImplies.set(imp, name);
  }
  let totalW = 0;
  let gotW = 0;
  for (const [name, pc] of p) {
    if (matcher.skills.get(name)!.kind !== kind) continue;
    let rc = r.get(name) ?? 0;
    const w = importance(pc);
    let alt = "";
    if (rc === 0) {
      for (const group of INTERCHANGEABLE) {
        if (group.includes(name)) {
          for (const other of group) {
            if (other !== name && (r.get(other) ?? 0) > 0) {
              alt = other;
              rc = r.get(other)!;
              break;
            }
          }
        }
        if (alt) break;
      }
    }
    let credit: number;
    let status: Status;
    let via: string;
    if (rc > 0) {
      credit = Math.pow(Math.min(1, rc / pc), COUNT_POWER);
      status = "match";
      via = alt;
    } else if (resumeImplies.has(name)) {
      credit = IMPLIED_CREDIT;
      status = "partial";
      via = resumeImplies.get(name)!;
    } else {
      credit = 0;
      status = "missing";
      via = "";
    }
    totalW += w;
    gotW += w * credit;
    rows.push({ skill: name, posting: pc, resume: rc, status, via, weight: w });
  }
  const pct = totalW ? (100 * gotW) / totalW : 100;
  rows.sort((a, b) => {
    if (a.weight !== b.weight) return b.weight - a.weight;
    if (a.posting !== b.posting) return b.posting - a.posting;
    const x = a.skill.toLowerCase();
    const y = b.skill.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return { pct, rows, totalW, gotW };
}

export function guessTitle(posting: string, title?: string): string {
  if (title && title.trim()) return title.trim();
  for (let line of normalize(posting).split(/\r\n|\r|\n|\v|\f|\x1c|\x1d|\x1e|\x85|\u2028|\u2029/)) {
    line = line.trim();
    if (line) return line.split(/\s[-|@,]\s/)[0].trim().slice(0, 80);
  }
  return "";
}

export function basics(resume: string, postingTitle: string) {
  const text = normalize(resume);
  const low = text.toLowerCase();
  const checks: [string, number, boolean][] = [];
  if (postingTitle) {
    const t = postingTitle.toLowerCase().replace(/\s+/g, " ").trim();
    checks.push(["Job title on resume", 3, low.replace(/\s+/g, " ").includes(t)]);
  }
  checks.push(["Email address", 1, /[\w.+-]+@[\w-]+\.[\w.]+/.test(text)]);
  checks.push(["Phone number", 1, /\+?\d[\d\s().-]{8,}\d/.test(text)]);
  checks.push([
    "Experience section",
    1,
    /^\s*(professional |work |relevant )?(experience|work history|employment)\b/m.test(low) ||
      text.includes("EXPERIENCE") ||
      text.includes("WORK HISTORY"),
  ]);
  checks.push(["Education section", 1, /^\s*education\b/m.test(low) || text.includes("EDUCATION")]);
  checks.push(["Skills section", 1, /^\s*(technical |core )?skills\b/m.test(low) || text.includes("SKILLS")]);
  const total = checks.reduce((s, c) => s + c[1], 0);
  const got = checks.reduce((s, c) => s + (c[2] ? c[1] : 0), 0);
  return { pct: (100 * got) / total, checks };
}

/** Python's round(): halves go to the even neighbour. */
export function pyRound(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

let shared: Matcher | null = null;

export function analyse(resume: string, posting: string, title?: string): ScoreResult {
  const matcher = (shared ??= new Matcher());
  const p = matcher.find(posting);
  const r = matcher.find(resume);

  const hard = scoreBucket(p.counts, r.counts, matcher, "hard");
  const soft = scoreBucket(p.counts, r.counts, matcher, "soft");

  let hw = hard.totalW;
  let hg = hard.gotW;
  const extras: TermRow[] = [];
  for (const info of otherTerms(posting, p.spans).values()) {
    const rc = countTerm(resume, info.term);
    hw += OTHER_TERM_WEIGHT;
    hg += rc ? OTHER_TERM_WEIGHT : 0;
    extras.push({ term: info.term, posting: info.count, resume: rc, status: rc ? "match" : "missing" });
  }
  const hardAll = hw ? (100 * hg) / hw : 100;

  const ptitle = guessTitle(posting, title);
  const b = basics(resume, ptitle);
  const overall = WEIGHT_HARD * hardAll + WEIGHT_SOFT * soft.pct + WEIGHT_BASICS * b.pct;
  return {
    overall: pyRound(overall),
    hard: pyRound(hardAll),
    soft: pyRound(soft.pct),
    basics: pyRound(b.pct),
    hardRows: hard.rows,
    softRows: soft.rows,
    otherTerms: extras,
    basicsChecks: b.checks.map(([check, , ok]) => ({ check, ok })),
    title: ptitle,
    postingSpans: p.spans.slice().sort((a, b) => a.start - b.start),
    resumeSpans: r.spans.slice().sort((a, b) => a.start - b.start),
    postingText: normalize(posting),
    resumeText: normalize(resume),
  };
}
