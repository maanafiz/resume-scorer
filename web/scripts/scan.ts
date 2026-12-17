// Scores a resume from the command line with the same code the website runs.
//
//   npx -y tsx scripts/scan.ts resume.pdf posting.txt [options]
//
// Options:
//   --keywords FILE        keyword list (same format as the website's box; see lib/keywords.ts)
//   --title "Job title"    job title to look for (else the list's Title line, else a guess from the posting)
//   --company "Name"       keeps the company's name out of the keywords
//   --save-keywords CSV    adds each keyword in the list to this file, for review later
//   --missing-only         hide what already matched
//   --json                 print the full report as JSON
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { readResume } from "../lib/extract";
import { parseKeywords } from "../lib/keywords";
import { buildReport } from "../lib/report";
import { isBuiltIn, type SkillRow } from "../lib/scorer";
import type { CheckGroup } from "../lib/types";

function usage(): never {
  console.error("usage: scan.ts RESUME POSTING [--keywords FILE] [--title T] [--company C] [--save-keywords CSV] [--missing-only] [--json]");
  process.exit(2);
}

const args = process.argv.slice(2);
const opt: Record<string, string | boolean> = {};
const pos: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--json" || a === "--missing-only") opt[a.slice(2)] = true;
  else if (a.startsWith("--")) {
    if (i + 1 >= args.length) usage();
    opt[a.slice(2)] = args[++i];
  } else pos.push(a);
}
if (pos.length !== 2) usage();

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function main() {
  const [resumePath, postingPath] = pos;
  const buf = readFileSync(resumePath);
  const resume = await readResume(new File([buf], basename(resumePath)));
  const posting = readFileSync(postingPath, "utf8").replace(/^\uFEFF/, "");
  const keywords = typeof opt.keywords === "string" ? readFileSync(opt.keywords, "utf8") : undefined;
  const rep = buildReport({
    resume,
    posting,
    title: typeof opt.title === "string" ? opt.title : "",
    company: typeof opt.company === "string" ? opt.company : undefined,
    keywords,
  });
  const r = rep.result;

  if (typeof opt["save-keywords"] === "string" && keywords) {
    const file = opt["save-keywords"];
    const list = parseKeywords(keywords);
    const rows = new Map([...r.hardRows, ...r.softRows].map((x) => [x.skill.toLowerCase(), x]));
    const today = new Date().toISOString().slice(0, 10);
    const company = typeof opt.company === "string" ? opt.company : "";
    let out = existsSync(file) ? "" : "date,company,job_title,keyword,spellings,kind,need,in_skill_list,counted_as,in_posting,on_resume\n";
    for (const it of list.items) {
      const row = rows.get((r.keywordMap?.[it.term] ?? it.term).toLowerCase());
      const builtIn = row ? isBuiltIn(row.skill) : false;
      out += [today, company, r.title, it.term, it.spellings.join(" | "), it.kind, it.need, builtIn ? "yes" : "no", row && builtIn ? row.skill : "", !row ? "" : row.reworded ? "reworded" : "yes", row ? row.resume : ""].map(csvCell).join(",") + "\n";
    }
    appendFileSync(file, out);
    console.error(`saved ${list.items.length} keywords to ${file}`);
  }

  if (opt.json) {
    console.log(JSON.stringify({ ...rep, result: { ...r, postingText: undefined, resumeText: undefined, postingSpans: undefined, resumeSpans: undefined } }, null, 1));
    return;
  }

  const L: string[] = [];
  L.push(`MATCH SCORE ${r.overall}%   hard ${r.hard}%  soft ${r.soft}%  basics ${r.basics}%   ${r.title ? `title: "${r.title}"` : "title: none found, pass --title"}`);
  const show = (name: string, rows: SkillRow[]) => {
    const list = opt["missing-only"] ? rows.filter((x) => x.status !== "match") : rows;
    const miss = rows.filter((x) => x.status !== "match").length;
    L.push("", `${name}: ${rows.length - miss} of ${rows.length} found`);
    for (const x of list) {
      const tags = [x.need, x.added ? "added" : "", x.status === "partial" ? `only via ${x.via}` : x.via ? `as ${x.via}` : ""].filter(Boolean).join(", ");
      L.push(`  ${x.status === "match" ? "ok  " : "MISS"} ${x.label.padEnd(36)} resume ${String(x.resume).padStart(2)}  posting ${String(x.posting).padStart(2)}${tags ? `   (${tags})` : ""}`);
    }
  };
  show("HARD SKILLS", r.hardRows);
  if (r.otherTerms.length) L.push(`  other terms: ${r.otherTerms.map((t) => `${t.term} ${t.status === "match" ? "ok" : "MISS"}`).join(", ")}`);
  show("SOFT SKILLS", r.softRows);
  const checks = (name: string, groups: CheckGroup[]) => {
    L.push("", name);
    for (const g of groups)
      for (const it of g.items) if (it.status !== "ok" || !opt["missing-only"]) L.push(`  ${{ ok: "ok  ", warn: "WARN", fail: "FAIL", info: "note" }[it.status]} [${g.name}] ${it.text}`);
  };
  checks("SEARCHABILITY", rep.searchability);
  checks("RECRUITER TIPS", rep.tips);
  checks("FORMATTING", rep.formatting);
  console.log(L.join("\n"));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
