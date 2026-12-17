// The scoring engine. The website and scripts/scan.ts both call analyse(), so they always agree.
// The skill lists live in skills.json.
import data from "./skills.json";
import type { KeywordList, Need } from "./keywords";

export type Kind = "hard" | "soft";
export type Status = "match" | "partial" | "missing";

export interface SkillRow {
  skill: string;
  /** How the posting writes it, e.g. "Continuous integration". */
  label: string;
  posting: number;
  resume: number;
  status: Status;
  via: string;
  weight: number;
  /** Set when the keyword list marks it required or preferred. */
  need?: Need;
  /** True when it came from the keyword list and not from the built-in skill list. */
  added?: boolean;
  /** True when the posting doesn't use these words, so it was counted once from the list. */
  reworded?: boolean;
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
  /** Parts of the posting about the company, pay or benefits, left out of keyword picking. */
  setAside: [number, number][];
  /** Each keyword in the list and the skill it was counted as. */
  keywordMap?: Record<string, string>;
}

// Settings (retuned Dec 17 2026 against 4 Jobscan scans).
export const WEIGHT_HARD = 0.6;
export const WEIGHT_SOFT = 0.1;
export const WEIGHT_BASICS = 0.3;
const IMPLIED_CREDIT = 0.0;
const OTHER_TERM_WEIGHT = 0.5;
const COUNT_POWER = 1.0;

export interface SkillDef {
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

type Surfaces = Map<string, Map<string, number>>;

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

  /** Counts per skill, and the matched spans (on the normalized text).
   * If `surfaces` is given, it collects how each skill was written. */
  find(text: string, surfaces?: Surfaces): { counts: Map<string, number>; spans: Span[] } {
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
      if (surfaces) {
        const w = text.slice(h.start, h.end).replace(/\s+/g, " ").trim();
        if (!surfaces.has(h.name)) surfaces.set(h.name, new Map());
        const forms = surfaces.get(h.name)!;
        let key = w;
        for (const k of forms.keys()) if (k.toLowerCase() === w.toLowerCase()) { key = k; break; }
        forms.set(key, (forms.get(key) ?? 0) + 1);
      }
    }
    // One mention per phrase: "Continuous Integration/Continuous Deployment
    // (CI/CD)" or "Artificial intelligence (AI)" names one skill once.
    let prev: Span | null = null;
    for (const h of [...taken].sort((a, b) => a.start - b.start)) {
      const joined = prev && prev.name === h.name && JOINER.test(text.slice(prev.end, h.start));
      if (!joined) counts.set(h.name, (counts.get(h.name) ?? 0) + 1);
      prev = h;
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

// Text between two names of one skill that makes them one mention: a slash
// or an opening bracket, as in "CI/CD" or "Artificial intelligence (AI)".
const JOINER = /^\s*(?:\/|\()\s*$/;

// ---------------- Posting clean-up ----------------
// Headings that start text about the company, pay or benefits. Their sections
// are left out of keyword picking until a heading about the job itself.
const BOILER_HEAD = new RegExp(
  "^(about (?!(?:the |this )?(?:role|team|job|position|opportunity)\\b|you\\b)\\S.*" +
    "|pay (?:transparency|ranges?)\\b.*|salary(?: range)?\\b.*|compensation\\b.*" +
    "|(?:our )?benefits\\b.*|perks\\b.*|what we offer\\b.*|equal (?:employment )?opportunit.*" +
    "|eeo\\b.*|accommodations?\\b.*|diversity\\b.*|our commitment\\b.*|why (?:join|work)\\b.*" +
    "|life at\\b.*|who we are\\b.*)$",
  "i",
);
const JOB_HEAD = new RegExp(
  "^(?:the (?:role|challenge|opportunity)\\b.*|about (?:the |this )?(?:role|team|job|position)\\b.*|about you\\b.*" +
    "|(?:main |key |your )?responsibilit.*|what you(?:'ll| will) (?:do|bring|need).*|(?:additional |minimum |basic )?requirements\\b.*" +
    "|(?:minimum |preferred |basic |required )?qualifications\\b.*|must have.*|nice to have.*|(?:required |preferred )?skills\\b.*" +
    "|job description\\b.*|duties\\b.*|you (?:have|bring|will)\\b.*|who you are\\b.*)$",
  "i",
);

function isHeading(line: string): boolean {
  return line.length > 0 && line.length <= 80 && !/[.,;]$/.test(line);
}

/** Fills set-aside text so positions in the posting stay the same. */
export const BLANK = "\u2007";

// Wording that only appears in legal notices, hiring-process notes, company
// introductions and benefits. A sentence with any of these is about the
// employer, not the job, so its words are not keywords. Kept specific, so a
// line about the work itself is never caught.
const ABOUT_EMPLOYER = new RegExp(
  [
    // equal opportunity, accommodation, legal
    "equal (?:employment )?opportunit", "\\beeo\\b", "affirmative action",
    "(?:require|request|need)s? (?:an? )?accommodation", "accommodations? (?:is|are|will be|can be) (?:available|provided|made)", "reasonable accommodation",
    "regardless of", "race, colou?r", "sexual orientation", "gender identity", "veteran status", "protected (?:characteristic|status|class)",
    "background (?:check|screening|investigation)", "pre-?employment", "drug (?:and alcohol )?(?:test|screen)", "fitness for duty",
    "legally (?:eligible|entitled|authori[sz]ed)", "eligible to work", "work authori[sz]ation", "visa sponsorship", "sponsor(?:ship)? (?:an? )?(?:employment |work )?visas?", "e-verify",
    // hiring process and privacy
    "hiring (?:process|decisions?|team)", "recruit(?:ment|ing) (?:process|team)", "\\bapplicants?\\b(?! tracking)", "final candidates",
    "candidates must", "privacy (?:notice|policy|statement)", "(?:personal )?(?:data|information) (?:is|will be) (?:processed|used|collected)",
    "how your data", "applications? (?:will be|are) (?:reviewed|considered)", "only (?:those )?(?:selected|shortlisted)",
    // diversity and belonging statements
    "indigenous peoples?", "authentic sel(?:f|ves)", "\\bbelonging\\b", "divers(?:e|ity) (?:cultures|backgrounds|perspectives|workforce)",
    "inclusive (?:workplace|environment|culture)", "underrepresented",
    // company introduction
    "(?:completed|announced) (?:its |the )?acquisition", "for more information", "headquartered", "founded in", "fortune \\d+",
    "publicly traded", "\\b(?:nyse|tsx|nasdaq):", "operat(?:es|ing) (?:in|across) (?:over |more than )?\\d+ countries",
    "is (?:a|an|the) (?:leading|global|world'?s|premier|fast-growing)", "take great pride", "brightest talent", "our employees drive",
    "great place to work", "best places to work",
    // pay and benefits
    "competitive (?:benefits|salary|pay|compensation|wages?)", "benefits? (?:package|plan|program)", "\\bpension\\b", "\\brrsp\\b",
    "\\b401\\(?k", "paid time off", "\\bpto\\b", "vacation (?:days|time|policy)", "weeks? (?:of )?(?:paid )?vacation", "parental leave", "health(?:care)? (?:and|&) dental", "salary range", "pay range",
  ].join("|"),
  "i",
);

// Web addresses and emails: never skills, and their dots look like ".NET".
const ADDRESS =
  /(?:https?:\/\/|www\.)[^\s,;)]*[^\s.,;:)]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|ca|org|gov|edu)(?:\/[^\s,;)]*[^\s.,;:)])?\b/gi;

/** Sentence spans in a line: ends at . ! or ? followed by a space and a capital. */
function sentences(line: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (const m of line.matchAll(/[.!?](?=\s+["'(]?[A-Z])/g)) {
    out.push([start, m.index + 1]);
    start = m.index + 1;
  }
  out.push([start, line.length]);
  return out;
}

/** Blank out text about the employer rather than the job: sections under
 * company, pay or benefits headings, and any sentence with legal, hiring,
 * company or benefits wording. Web addresses and emails are blanked too.
 * Positions stay the same, so highlights still line up. */
export function stripBoilerplate(text: string): { text: string; ranges: [number, number][] } {
  const chars = text.split("");
  const blank = new Array<boolean>(text.length).fill(false);
  const mark = (a: number, b: number) => {
    for (let i = a; i < b; i++) if (text[i] !== "\n") blank[i] = true;
  };
  let skipping = false;
  let pos = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/:+$/, "").trim();
    if (isHeading(line)) {
      if (BOILER_HEAD.test(line)) skipping = true;
      else if (JOB_HEAD.test(line)) skipping = false;
    }
    if (skipping && raw) mark(pos, pos + raw.length);
    else for (const [a, b] of sentences(raw)) if (ABOUT_EMPLOYER.test(raw.slice(a, b))) mark(pos + a, pos + b);
    pos += raw.length + 1;
  }
  for (const m of text.matchAll(ADDRESS)) mark(m.index, m.index + m[0].length);

  const ranges: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    if (!blank[i]) continue;
    chars[i] = BLANK;
    const last = ranges[ranges.length - 1];
    if (last && last[1] >= i - 1) last[1] = i + 1;
    else ranges.push([i, i + 1]);
  }
  return { text: chars.join(""), ranges };
}

const NAME_STOP = new Set(["inc", "ltd", "llc", "corp", "co", "the", "and", "of", "group"]);

/** Words and short forms of the company's name: 'Electronic Arts (EA)' -> electronic, arts, ea. */
export function nameWords(company?: string): Set<string> {
  const words = new Set<string>();
  if (company) {
    for (const w of company.match(/[A-Za-z][A-Za-z0-9&]*/g) ?? []) words.add(w.toLowerCase());
    const caps = (company.replace(/\(.*?\)/g, "").match(/[A-Za-z][A-Za-z0-9&]*/g) ?? []).filter((w) => /[A-Z]/.test(w[0]));
    if (caps.length >= 2) words.add(caps.map((w) => w[0]).join("").toLowerCase());
  }
  return new Set([...words].filter((w) => !NAME_STOP.has(w)));
}

/** Acronyms the posting spells out as a name: 'Electronic Arts Information Technology (EAIT)'. */
function namedAcronyms(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/((?:[A-Z][\w&-]*\s+){1,6})\(([A-Z]{2,8})\)/g)) {
    const initials = m[1].split(/\s+/).filter(Boolean).map((w) => w[0]).join("");
    if (initials.toUpperCase().endsWith(m[2]) || m[2] === initials.toUpperCase()) out.add(m[2].toLowerCase());
  }
  return out;
}

/** A bare acronym counts only this close to a known hard skill, on the same line. */
const NEAR = 30;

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

function otherTerms(posting: string, taken: Span[], matcher: Matcher, company?: string) {
  const text = normalize(posting);
  const skip = new Set([...nameWords(company), ...namedAcronyms(text)]);
  const found = new Map<string, { term: string; count: number }>();
  TECH_TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TECH_TOKEN.exec(text)) !== null) {
    const s = m.index;
    const e = s + m[0].length;
    if (taken.some((t) => s < t.end && t.start < e)) continue;
    const tok = stripChars(m[0], ".-/", false, true);
    const low = tok.toLowerCase();
    const isUpper = tok === tok.toUpperCase() && /[A-Za-z]/.test(tok);
    if (skip.has(low) || [...skip].some((a) => a.length >= 2 && isUpper && low.startsWith(a) && low.length - a.length <= 3)) continue;
    if (/^[A-Z][A-Z0-9]{1,6}$/.test(tok)) {
      // Plain acronyms (EA, FIFA, PAY) are usually names, not tools: keep one
      // only when it sits next to a known skill, as in "WCF, REST, jQuery".
      const ms = s;
      const me = e;
      const near = (t: Span) => {
        const [a, b] = t.end <= ms ? [t.end, ms] : [me, t.start];
        return matcher.skills.get(t.name)?.kind === "hard" && b - a >= 0 && b - a <= NEAR && !text.slice(a, b).includes("\n");
      };
      if (!taken.some(near)) continue;
    }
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

/** Show the skill the way the posting writes it ("Continuous integration", "CSS3"). */
function labelFor(name: string, surfaces?: Surfaces): string {
  const forms = surfaces?.get(name);
  if (!forms || forms.size === 0) return name;
  let best = "";
  let bc = -1;
  for (const [f, c] of forms) {
    if (c > bc || (c === bc && f.length > best.length)) {
      best = f;
      bc = c;
    }
  }
  const strip = (x: string) => x.toLowerCase().replace(/s+$/, "");
  if (best.toLowerCase() === name.toLowerCase() || strip(best) === strip(name)) return name;
  if (best === best.toLowerCase() && best !== best.toUpperCase()) best = best[0].toUpperCase() + best.slice(1);
  return best;
}

function scoreBucket(p: Map<string, number>, r: Map<string, number>, matcher: Matcher, kind: Kind, surfaces?: Surfaces) {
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
    rows.push({ skill: name, label: labelFor(name, surfaces), posting: pc, resume: rc, status, via, weight: w });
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

/** One form for comparing titles: lower case, single spaces, and any dash or
 * slash spaced the same, so "Developer – II" matches "Developer-II". */
export function titleKey(s: string): string {
  return normalize(s)
    .replace(/\u2212/g, "-")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*([-/])\s*/g, " $1 ")
    .trim();
}

/** True when the title appears in the text, however its dashes are spaced. */
export function hasTitle(text: string, title: string): boolean {
  const t = titleKey(title);
  return Boolean(t) && titleKey(text).includes(t);
}

// Lines that sites put above a posting, which are never the job title.
const HEADER_LINE =
  /^(?:about (?:the|this) (?:job|role|position|opportunity)|(?:full )?job description|description|job details|details|overview|(?:position|role|job) (?:overview|summary)|summary|the (?:role|opportunity|position)|easy apply|apply(?: now)?|save|show (?:more|less)|job|position)$/i;
// Words that end most job titles.
const ROLE_WORD =
  "developer|engineer|architect|analyst|specialist|manager|lead|administrator|designer|scientist|consultant|programmer|tester|coordinator|director|officer|technician|associate|intern|technologist|owner|head|strategist|advisor|representative|dba";
const ROLE_END = new RegExp(`\\b(?:${ROLE_WORD})s?\\b(?:\\s+(?:i{1,3}|iv|v|\\d))?\\s*$`, "i");
const ROLE_ANY = new RegExp(`\\b(?:${ROLE_WORD})s?\\b`, "i");
const ROLE_IN_TEXT = new RegExp(
  "\\b(?:[Aa]s (?:a|an|our)|[Ww]e(?:'re| are) (?:looking for|seeking|hiring) (?:a|an)|(?:[Ss]eeking|[Hh]iring) (?:a|an)|[Jj]oin (?:us|our team) as (?:a|an))\\s+" +
    "((?:[A-Z.][\\w#+./&-]*|of|and|&|-)(?:\\s+(?:[A-Z.][\\w#+./&-]*|of|and|&|-|I{1,3}|IV)){0,7})",
  "g",
);

/** The title as written above the posting, or in a phrase such as "As a Senior
 * Software Developer, you will". Empty when neither is found: the caller then
 * asks for it rather than check a wrong title. */
export function guessTitle(posting: string, title?: string): string {
  if (title && title.trim()) return title.trim();
  const text = normalize(posting);
  const lines = text.split(/\r\n|\r|\n|\v|\f|\u2028|\u2029/).map((l) => l.trim()).filter(Boolean);
  for (const raw of lines.slice(0, 6)) {
    if (HEADER_LINE.test(raw.replace(/:+$/, ""))) continue;
    let line = raw.split(/\s[|@]\s|\s+at\s+/)[0].trim();
    // "Software Engineer II - Emburse": keep the part with the role word.
    // A one-word left part ("Specialist - IT Apps Dev") is not a whole title, so keep the line.
    const [left, ...rest] = line.split(/\s+-\s+/);
    if (rest.length && ROLE_ANY.test(left) && left.trim().split(/\s+/).length >= 2) line = left.trim();
    const words = line.split(/\s+/);
    const plain = words.filter((w) => /^[a-z]/.test(w) && !/^(?:of|and|to|for|in|the|or|with)$/.test(w));
    if (line.length <= 80 && words.length <= 10 && !plain.length && !/[.!?]$/.test(line) && ROLE_ANY.test(line)) return line;
  }
  for (const m of text.matchAll(ROLE_IN_TEXT)) {
    const words = m[1].replace(/[\s,&-]+$/, "").split(/\s+/);
    // Trim to the last role word, so "Senior Software Developer You" ends at "Developer".
    let end = -1;
    words.forEach((w, i) => { if (ROLE_END.test(w)) end = i; });
    if (end >= 0 && end + 1 >= 2) return words.slice(0, end + 1).join(" ");
  }
  return "";
}

export function basics(resume: string, postingTitle: string) {
  const text = normalize(resume);
  const low = text.toLowerCase();
  const checks: [string, number, boolean][] = [];
  if (postingTitle) {
    checks.push(["Job title on resume", 3, hasTitle(text, postingTitle)]);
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

/** True when the name is one of the built-in skills in skills.json. */
export function isBuiltIn(name: string): boolean {
  return (shared ??= new Matcher()).skills.has(name);
}

/** A one-word acronym (ETL, SOX) is matched in capitals only, so "sox" in a word list won't count. */
function customAlias(s: string): string {
  return /^[A-Z0-9]{2,5}$/.test(s) && /[A-Z]/.test(s) ? `cs:${s}` : s;
}

/** Ties each keyword in the list to a built-in skill, or makes a new skill for it. */
function resolveList(list: KeywordList, base: Matcher) {
  const custom: SkillDef[] = [];
  const need = new Map<string, Need>();
  const map: Record<string, string> = {};
  const lower = new Map([...base.skills.keys()].map((n) => [n.toLowerCase(), n]));
  for (const it of list.items) {
    let known: string | null = null;
    for (const sp of it.spellings) {
      const t = normalize(sp).trim();
      known = lower.get(t.toLowerCase()) ?? null;
      if (!known) {
        const { spans } = base.find(t);
        if (spans.length === 1 && spans[0].start === 0 && spans[0].end === t.length) known = spans[0].name;
      }
      if (known) break;
    }
    let name = known;
    if (!name) {
      const t = normalize(it.term).trim();
      name = custom.find((c) => c.name.toLowerCase() === t.toLowerCase())?.name ?? null;
      if (!name) {
        name = t;
        custom.push({ name, kind: it.kind, aliases: it.spellings.map((x) => customAlias(normalize(x).trim())), implies: [] });
      }
    }
    if (!need.has(name) || it.need === "required") need.set(name, it.need);
    map[it.term] = name;
  }
  return { custom, need, map, customNames: new Set(custom.map((c) => c.name)) };
}

export function analyse(resume: string, posting: string, title?: string, company?: string, keywords?: KeywordList): ScoreResult {
  const base = (shared ??= new Matcher());
  const list = keywords && keywords.items.length ? resolveList(keywords, base) : null;
  const matcher = list && list.custom.length ? new Matcher([...SKILLS, ...list.custom]) : base;
  const fullPosting = posting;
  const cleaned = stripBoilerplate(normalize(posting));
  posting = cleaned.text;
  const surfaces: Surfaces = new Map();
  const p = matcher.find(posting, surfaces);
  const r = matcher.find(resume);

  // A keyword from the list counts once even where the posting words it differently.
  const forced = new Set<string>();
  if (list) for (const name of list.need.keys()) if (!p.counts.has(name)) { p.counts.set(name, 1); forced.add(name); }

  const hard = scoreBucket(p.counts, r.counts, matcher, "hard", surfaces);
  const soft = scoreBucket(p.counts, r.counts, matcher, "soft", surfaces);
  if (list)
    for (const row of [...hard.rows, ...soft.rows]) {
      const n = list.need.get(row.skill);
      if (n) row.need = n;
      if (forced.has(row.skill) || list.customNames.has(row.skill)) row.added = true;
      if (forced.has(row.skill)) row.reworded = true;
    }

  let hw = hard.totalW;
  let hg = hard.gotW;
  const extras: TermRow[] = [];
  for (const info of otherTerms(posting, p.spans, matcher, company).values()) {
    const rc = countTerm(resume, info.term);
    hw += OTHER_TERM_WEIGHT;
    hg += rc ? OTHER_TERM_WEIGHT : 0;
    extras.push({ term: info.term, posting: info.count, resume: rc, status: rc ? "match" : "missing" });
  }
  const hardAll = hw ? (100 * hg) / hw : 100;

  const ptitle = guessTitle(fullPosting, title || keywords?.title);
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
    postingText: normalize(fullPosting),
    resumeText: normalize(resume),
    setAside: cleaned.ranges,
    keywordMap: list?.map,
  };
}
