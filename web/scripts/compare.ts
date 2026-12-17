// Checks the web scorer against scorer.py on pairs of text files.
// Usage: npx tsx scripts/compare.ts resume1.txt posting1.txt [resume2.txt posting2.txt ...]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyse } from "../lib/scorer";

const args = process.argv.slice(2);
const py = resolve(__dirname, "../../scorer.py");
let bad = 0;
for (let i = 0; i < args.length; i += 2) {
  const [rf, pf] = [args[i], args[i + 1]];
  const want = JSON.parse(execFileSync("python3", ["-I", py, rf, pf, "--json"], { encoding: "utf8" }));
  const got = analyse(readFileSync(rf, "utf8").replace(/^\uFEFF/, ""), readFileSync(pf, "utf8").replace(/^\uFEFF/, ""));
  const a = [want.overall, want.hard, want.soft, want.basics].join("/");
  const b = [got.overall, got.hard, got.soft, got.basics].join("/");
  const rowsA = JSON.stringify(want.hard_rows.map((r: any) => [r.skill, r.status, r.resume, r.posting]));
  const rowsB = JSON.stringify(got.hardRows.map((r) => [r.skill, r.status, r.resume, r.posting]));
  const termsA = JSON.stringify(want.other_terms.map((r: any) => [r.term, r.status]));
  const termsB = JSON.stringify(got.otherTerms.map((r) => [r.term, r.status]));
  const ok = a === b && rowsA === rowsB && termsA === termsB && want.title === got.title;
  if (!ok) bad++;
  console.log(`${ok ? "same" : "DIFF"}  ${rf.split("/").pop()}  python ${a}  web ${b}`);
  if (!ok && rowsA !== rowsB) console.log("  rows differ\n  py:", rowsA.slice(0, 600), "\n  js:", rowsB.slice(0, 600));
  if (!ok && termsA !== termsB) console.log("  terms py:", termsA, "\n  terms js:", termsB);
}
process.exit(bad ? 1 : 0);
