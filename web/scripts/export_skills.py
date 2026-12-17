#!/usr/bin/env python3
"""Copy the skill lists from ../skills.py into lib/skills.json for the web app.

Run from the web folder after editing skills.py:  python3 scripts/export_skills.py
"""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root))
from skills import SKILLS, NOT_SKILLS, INTERCHANGEABLE  # noqa: E402

out = {
    "skills": [{"name": n, "kind": k, "aliases": a, "implies": i} for n, k, a, i in SKILLS],
    "notSkills": sorted(NOT_SKILLS),
    "interchangeable": INTERCHANGEABLE,
}
dest = Path(__file__).resolve().parents[1] / "lib" / "skills.json"
dest.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {len(SKILLS)} skills to {dest}")
