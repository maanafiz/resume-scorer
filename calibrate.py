#!/usr/bin/env python3
"""Compare this scorer with Jobscan scores you already have.
Usage: python3 calibrate.py <folder>
The folder holds postings/<name>.txt, resumes/<name>.txt and jobscan.txt
(one line per job: name score)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import scorer

def run(folder, quiet=False):
    folder = Path(folder)
    target = {}
    for line in (folder / "jobscan.txt").read_text().splitlines():
        if line.strip():
            n, s = line.split()
            target[n] = float(s)
    m = scorer.Matcher(scorer.SKILLS)
    errs = []
    for n, t in target.items():
        r = scorer.analyse((folder / "resumes" / f"{n}.txt").read_text(),
                           (folder / "postings" / f"{n}.txt").read_text(), matcher=m)
        errs.append(r["overall"] - t)
        if not quiet:
            print(f"{n:<10} ours {r['overall']:>3}%  Jobscan {t:>3.0f}%  diff {r['overall']-t:+.0f}"
                  f"   (hard {r['hard']}, soft {r['soft']}, basics {r['basics']})")
    mae = sum(abs(e) for e in errs) / len(errs)
    if not quiet:
        print(f"average gap: {mae:.1f} points")
    return mae

if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "calibration")
