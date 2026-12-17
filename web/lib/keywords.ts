// The keyword list Claude writes for a posting, pasted into the app or passed to scripts/scan.ts.
//
// Format, one section per line (a section header alone on its line also works, with items below it):
//   Title: Senior Software Developer
//   Required hard: C#, ASP.NET Core, SQL Server
//   Preferred hard: Kubernetes, Azure DevOps | ADO
//   Required soft: communication
//   Preferred soft: mentoring
// "|" gives other spellings of one keyword. A line with no label counts as required hard skills.
import type { Kind } from "./scorer";

export type Need = "required" | "preferred";

export interface AddedKeyword {
  term: string;
  kind: Kind;
  need: Need;
  /** Every spelling to look for, the term first. */
  spellings: string[];
}

export interface KeywordList {
  title?: string;
  items: AddedKeyword[];
}

const HEAD = /^\s*(?:[-*•]\s*)?([A-Za-z ]{2,40}?)\s*:\s*(.*)$/;

function section(label: string): { kind: Kind; need: Need } | "title" | null {
  const l = label.toLowerCase();
  if (/^(job )?title$/.test(l)) return "title";
  const soft = /\bsoft\b/.test(l);
  const hard = /\b(hard|technical|tech|tools?)\b/.test(l);
  const pref = /\b(preferred|nice|bonus|optional|plus|desired|asset)\b/.test(l);
  const req = /\b(required|must|minimum|need(ed)?|requirements?)\b/.test(l);
  if (!soft && !hard && !pref && !req && !/\b(skills?|keywords?)\b/.test(l)) return null;
  return { kind: soft ? "soft" : "hard", need: pref ? "preferred" : "required" };
}

export function parseKeywords(text: string): KeywordList {
  const out: KeywordList = { items: [] };
  const seen = new Map<string, AddedKeyword>();
  let cur: { kind: Kind; need: Need } = { kind: "hard", need: "required" };
  const add = (raw: string) => {
    const spellings = raw
      .split("|")
      .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim().replace(/[.;]+$/, ""))
      .filter((s) => s.length > 0 && s.length <= 60);
    if (!spellings.length) return;
    const key = spellings[0].toLowerCase();
    const had = seen.get(key);
    if (had) {
      if (cur.need === "required") had.need = "required";
      for (const s of spellings) if (!had.spellings.some((x) => x.toLowerCase() === s.toLowerCase())) had.spellings.push(s);
      return;
    }
    const item: AddedKeyword = { term: spellings[0], kind: cur.kind, need: cur.need, spellings };
    seen.set(key, item);
    out.items.push(item);
  };
  for (const line of text.replace(/\r/g, "").split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = line.match(HEAD);
    let rest = line;
    if (m) {
      const s = section(m[1]);
      if (s === "title") {
        if (m[2].trim()) out.title = m[2].trim();
        continue;
      }
      if (s) {
        cur = s;
        rest = m[2];
      }
    }
    for (const part of rest.split(/[,;]/)) add(part);
  }
  return out;
}

/** Writes a list back in the same format, for showing and saving. */
export function formatKeywords(list: KeywordList): string {
  const lines: string[] = [];
  if (list.title) lines.push(`Title: ${list.title}`);
  for (const need of ["required", "preferred"] as Need[])
    for (const kind of ["hard", "soft"] as Kind[]) {
      const items = list.items.filter((i) => i.need === need && i.kind === kind);
      if (items.length) lines.push(`${need[0].toUpperCase()}${need.slice(1)} ${kind}: ${items.map((i) => i.spellings.join(" | ")).join(", ")}`);
    }
  return lines.join("\n");
}
