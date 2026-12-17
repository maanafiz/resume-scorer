// Lists the keywords Claude added that aren't in the built-in skill list yet, most used first.
//   npx -y tsx scripts/keywords-review.ts added-keywords.csv
import { readFileSync } from "node:fs";

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(cell), (cell = "");
    else if (c === "\n") row.push(cell), rows.push(row), (row = []), (cell = "");
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows;
}

const file = process.argv[2];
if (!file) {
  console.error("usage: keywords-review.ts CSV");
  process.exit(2);
}
const [head, ...rows] = parseCsv(readFileSync(file, "utf8"));
const col = (n: string) => head.indexOf(n);
const by = new Map<string, { term: string; kind: string; jobs: Set<string>; required: number; spellings: Set<string> }>();
for (const r of rows) {
  if (r[col("in_skill_list")] !== "no") continue;
  const key = r[col("keyword")].toLowerCase();
  if (!by.has(key)) by.set(key, { term: r[col("keyword")], kind: r[col("kind")], jobs: new Set(), required: 0, spellings: new Set() });
  const e = by.get(key)!;
  e.jobs.add(`${r[col("company")]}|${r[col("job_title")]}`);
  if (r[col("need")] === "required") e.required++;
  for (const s of r[col("spellings")].split("|")) e.spellings.add(s.trim());
}
const list = [...by.values()].sort((a, b) => b.jobs.size - a.jobs.size || a.term.localeCompare(b.term));
console.log(`${list.length} keywords not in the skill list, from ${new Set(rows.map((r) => `${r[col("company")]}|${r[col("job_title")]}`)).size} postings\n`);
for (const e of list) console.log(`${String(e.jobs.size).padStart(3)} jobs  ${e.kind.padEnd(4)}  ${e.term}${e.spellings.size > 1 ? `  (${[...e.spellings].join(", ")})` : ""}${e.required ? `  required in ${e.required}` : ""}`);
