// Compares this scorer with Jobscan scores you already have.
//   npx -y tsx scripts/calibrate.ts FOLDER
// FOLDER holds postings/<name>.txt, resumes/<name>.txt and jobscan.txt (one line per job: name score).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyse } from "../lib/scorer";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: calibrate.ts FOLDER");
  process.exit(2);
}
const gaps: number[] = [];
for (const line of readFileSync(join(dir, "jobscan.txt"), "utf8").split("\n")) {
  const [name, s] = line.trim().split(/\s+/);
  if (!name || !s) continue;
  const r = analyse(readFileSync(join(dir, "resumes", `${name}.txt`), "utf8"), readFileSync(join(dir, "postings", `${name}.txt`), "utf8"));
  const gap = r.overall - Number(s);
  gaps.push(gap);
  console.log(`${name.padEnd(10)} ours ${String(r.overall).padStart(3)}%  Jobscan ${s.padStart(3)}%  diff ${gap >= 0 ? "+" : ""}${gap}   (hard ${r.hard}, soft ${r.soft}, basics ${r.basics})`);
}
console.log(`average gap: ${(gaps.reduce((a, b) => a + Math.abs(b), 0) / gaps.length).toFixed(1)} points`);
