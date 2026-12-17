#!/usr/bin/env python3
"""Resume vs job posting match scorer (hard skills, soft skills, basics).

Usage examples:
  python3 scorer.py resume.txt posting.txt
  python3 scorer.py resume.docx posting.txt --title "Senior Software Developer"
  python3 scorer.py                  # asks you to paste both texts

Only uses the Python standard library. PDF input needs the `pypdf` package
or the `pdftotext` command.
"""
import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from skills import SKILLS, NOT_SKILLS, HARD, SOFT, INTERCHANGEABLE  # noqa: E402

# ---------------- Settings (tuned against 4 Jobscan scans, Dec 2026) ----------------
WEIGHT_HARD = 0.70       # share of the overall score from hard skills
WEIGHT_SOFT = 0.10       # share from soft skills
WEIGHT_BASICS = 0.20     # share from basics (job title, contact info, sections)
IMPLIED_CREDIT = 0.0     # credit when the resume shows a skill only indirectly
OTHER_TERM_WEIGHT = 0.5  # weight of extra terms not in the skill lists
COUNT_POWER = 0.5       # >0: a skill named less often in the resume than in the posting gets less credit
WORD_CHARS = "a-z0-9"


# ---------------- Reading input ----------------
def read_docx(path):
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8", "ignore")
    xml = re.sub(r"</w:p>", "\n", xml)
    xml = re.sub(r"<w:tab/>", "\t", xml)
    text = re.sub(r"<[^>]+>", "", xml)
    for a, b in (("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'")):
        text = text.replace(a, b)
    return text


def read_pdf(path):
    try:
        from pypdf import PdfReader  # type: ignore
        return "\n".join((p.extract_text() or "") for p in PdfReader(str(path)).pages)
    except ImportError:
        pass
    if shutil.which("pdftotext"):
        return subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, text=True).stdout
    sys.exit("To read a PDF, run:  python3 -m pip install pypdf   (or save the file as .txt or .docx)")


def read_google_doc(url):
    m = re.search(r"/document/d/([A-Za-z0-9_-]+)", url)
    if not m:
        sys.exit("That doesn't look like a Google Doc link.")
    export = f"https://docs.google.com/document/d/{m.group(1)}/export?format=txt"
    try:
        with urllib.request.urlopen(export, timeout=20) as r:
            body = r.read().decode("utf-8-sig", "ignore")
    except Exception as e:  # noqa: BLE001
        sys.exit(f"Couldn't download the Google Doc ({e}).\n"
                 "In Google Docs use File > Download > Plain text (.txt), then pass that file.")
    if "<html" in body[:500].lower():
        sys.exit("The Google Doc is private, so it can't be read by link.\n"
                 "In Google Docs use File > Download > Plain text (.txt), then pass that file.")
    return body


def read_input(source, label):
    if source is None or source == "-":
        print(f"\nPaste the {label} text. When done, type END on its own line and press Enter:")
        lines = []
        for line in sys.stdin:
            if line.strip() == "END":
                break
            lines.append(line)
        return "".join(lines)
    if source.startswith("http"):
        return read_google_doc(source)
    p = Path(source).expanduser()
    if not p.exists():
        sys.exit(f"File not found: {source}")
    ext = p.suffix.lower()
    if ext == ".docx":
        return read_docx(p)
    if ext == ".pdf":
        return read_pdf(p)
    return p.read_text(encoding="utf-8-sig", errors="ignore")


# ---------------- Matching ----------------
def normalize(text):
    text = text.replace("\u00a0", " ").replace("\u2019", "'").replace("\u2018", "'")
    text = re.sub(r"[\u2010-\u2015]", "-", text)
    text = re.sub(r"[\u201c\u201d]", '"', text)
    text = re.sub(r"[ \t\u200b]+", " ", text)  # PDFs often put two spaces between words
    return text


def alias_pattern(alias):
    """Turn an alias into a regex with word boundaries and small spelling slack."""
    if alias.startswith("re:"):
        core = alias[3:]
        tail_letter = False
    else:
        parts = []
        for ch in alias:
            if ch == " ":
                parts.append(r"[\s\-]+")
            elif ch == "-":
                parts.append(r"[\s\-]?")
            elif ch == "/":
                parts.append(r"\s*/\s*")
            else:
                parts.append(re.escape(ch))
        core = "".join(parts)
        tail_letter = alias[-1].isalpha() and len(alias) >= 4 and not alias.endswith("s")
    if tail_letter:
        core += r"(?:s|es)?"
    return rf"(?<![a-z0-9]){core}(?![a-z0-9])"


class Matcher:
    def __init__(self, skills):
        self.skills = {}
        self.rules = []  # (compiled regex, skill name, case_sensitive, alias length)
        for name, kind, aliases, implies in skills:
            self.skills[name] = {"kind": kind, "implies": implies}
            for a in aliases:
                cs = a.startswith("cs:")
                raw = a[3:] if cs else a
                pat = alias_pattern(raw if cs else raw.lower())
                pat = pat.replace("(?<![a-z0-9])", "(?<![A-Za-z0-9])").replace("(?![a-z0-9])", "(?![A-Za-z0-9])") if cs else pat
                self.rules.append((re.compile(pat, 0 if cs else re.IGNORECASE), name, len(raw)))
        self._implied_cache = {}

    def find(self, text):
        """Return {skill: count} and the list of matched spans."""
        text = normalize(text)
        hits = []
        for rx, name, _ in self.rules:
            for m in rx.finditer(text):
                hits.append((m.start(), m.end(), name))
        # Longest match wins where matches overlap ("SQL Server" beats "SQL").
        hits.sort(key=lambda h: (-(h[1] - h[0]), h[0]))
        taken = []
        counts = {}
        for s, e, name in hits:
            if any(s < te and ts < e for ts, te in taken):
                continue
            taken.append((s, e))
            counts[name] = counts.get(name, 0) + 1
        return counts, taken

    def implied_by(self, name, seen=None):
        """All skills that `name` proves, following implies links."""
        if name in self._implied_cache:
            return self._implied_cache[name]
        out = set()
        stack = list(self.skills.get(name, {}).get("implies", []))
        while stack:
            s = stack.pop()
            if s in out:
                continue
            out.add(s)
            stack.extend(self.skills.get(s, {}).get("implies", []))
        self._implied_cache[name] = out
        return out


TECH_TOKEN = re.compile(r"(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9.+#/\-]*[A-Za-z0-9+#](?![A-Za-z0-9])")


def looks_technical(tok):
    if tok.lower().strip(".") in NOT_SKILLS or len(tok) < 2:
        return False
    if re.search(r"[a-z][A-Z]", tok):            # CamelCase: BigQuery, WireMock
        return True
    if re.fullmatch(r"[A-Z][A-Z0-9]{1,6}", tok):  # Acronym: HL7, FHIR, GCP
        return True
    if re.search(r"[#+]|\.[a-z]", tok):         # C#, C++, Node.js
        return True
    return False


def other_terms(posting, taken_spans):
    """Spot tech-looking words in the posting that the skill lists don't cover."""
    text = normalize(posting)
    found = {}
    for m in TECH_TOKEN.finditer(text):
        if any(m.start() < te and ts < m.end() for ts, te in taken_spans):
            continue
        tok = m.group(0).rstrip(".-/")
        if looks_technical(tok):
            key = tok.lower()
            found.setdefault(key, {"term": tok, "count": 0})
            found[key]["count"] += 1
    return found


def count_term(text, term):
    rx = re.compile(r"(?<![A-Za-z0-9])" + re.escape(term) + r"(?![A-Za-z0-9])", re.IGNORECASE)
    return len(rx.findall(normalize(text)))


# ---------------- Scoring ----------------
def importance(freq):
    """A skill named more often in the posting counts more (1, 1.5, 2 max)."""
    return 1 + 0.5 * min(freq - 1, 2)


def score_bucket(posting_counts, resume_counts, matcher, kind):
    rows = []
    resume_implies = {}
    for r in resume_counts:
        for imp in matcher.implied_by(r):
            resume_implies.setdefault(imp, r)
    total_w = got_w = 0.0
    for name, pc in posting_counts.items():
        if matcher.skills[name]["kind"] != kind:
            continue
        rc = resume_counts.get(name, 0)
        w = importance(pc)
        alt = ""
        if rc == 0:
            for group in INTERCHANGEABLE:
                if name in group:
                    for other in group:
                        if other != name and resume_counts.get(other, 0) > 0:
                            alt, rc = other, resume_counts[other]
                            break
                if alt:
                    break
        if rc > 0:
            credit, status, via = min(1.0, rc / pc) ** COUNT_POWER, "match", alt
        elif name in resume_implies:
            credit, status, via = IMPLIED_CREDIT, "partial", resume_implies[name]
        else:
            credit, status, via = 0.0, "missing", ""
        total_w += w
        got_w += w * credit
        rows.append({"skill": name, "posting": pc, "resume": rc, "status": status, "via": via, "weight": w})
    pct = 100.0 * got_w / total_w if total_w else 100.0
    rows.sort(key=lambda r: (-r["weight"], -r["posting"], r["skill"].lower()))
    return pct, rows, total_w, got_w


def guess_title(posting, title):
    if title:
        return title
    for line in normalize(posting).splitlines():
        line = line.strip()
        if line:
            return re.split(r"\s[-|@,]\s", line)[0].strip()[:80]
    return ""


def basics(resume, posting_title):
    text = normalize(resume)
    low = text.lower()
    checks = []
    if posting_title:
        t = re.sub(r"\s+", " ", posting_title.lower()).strip()
        checks.append(("Job title on resume", 3, t in re.sub(r"\s+", " ", low)))
    checks.append(("Email address", 1, bool(re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", text))))
    checks.append(("Phone number", 1, bool(re.search(r"\+?\d[\d\s().-]{8,}\d", text))))
    checks.append(("Experience section", 1, bool(re.search(r"^\s*(professional |work |relevant )?(experience|work history|employment)\b", low, re.M)) or "EXPERIENCE" in text or "WORK HISTORY" in text))
    checks.append(("Education section", 1, bool(re.search(r"^\s*education\b", low, re.M)) or "EDUCATION" in text))
    checks.append(("Skills section", 1, bool(re.search(r"^\s*(technical |core )?skills\b", low, re.M)) or "SKILLS" in text))
    total = sum(w for _, w, _ in checks)
    got = sum(w for _, w, ok in checks if ok)
    return 100.0 * got / total, checks


def analyse(resume, posting, title=None, matcher=None):
    matcher = matcher or Matcher(SKILLS)
    p_counts, p_spans = matcher.find(posting)
    r_counts, _ = matcher.find(resume)

    hard_pct, hard_rows, hw, hg = score_bucket(p_counts, r_counts, matcher, HARD)
    soft_pct, soft_rows, _, _ = score_bucket(p_counts, r_counts, matcher, SOFT)

    extras = []
    for key, info in other_terms(posting, p_spans).items():
        rc = count_term(resume, info["term"])
        w = OTHER_TERM_WEIGHT
        hw += w
        hg += w if rc else 0
        extras.append({"term": info["term"], "posting": info["count"], "resume": rc,
                       "status": "match" if rc else "missing"})
    hard_all_pct = 100.0 * hg / hw if hw else 100.0

    ptitle = guess_title(posting, title)
    basics_pct, basic_checks = basics(resume, ptitle)
    overall = WEIGHT_HARD * hard_all_pct + WEIGHT_SOFT * soft_pct + WEIGHT_BASICS * basics_pct
    return {
        "overall": round(overall),
        "hard": round(hard_all_pct), "soft": round(soft_pct), "basics": round(basics_pct),
        "hard_rows": hard_rows, "soft_rows": soft_rows, "other_terms": extras,
        "basics_checks": [{"check": c, "ok": ok} for c, _, ok in basic_checks],
        "title": ptitle,
    }


# ---------------- Report ----------------
def table(rows, label_key="skill"):
    out = []
    for r in rows:
        name = r[label_key]
        if r["status"] == "partial":
            name += f"  (only via {r['via']})"
        out.append(f"    {name:<44} {r['posting']:>7} {r['resume']:>7}")
    return "\n".join(out)


def report(res, show_matched=True):
    L = []
    L.append("=" * 64)
    L.append(f"  MATCH SCORE: {res['overall']}%")
    L.append("=" * 64)
    L.append(f"  Hard skills : {res['hard']:>3}%   (counts {int(WEIGHT_HARD*100)}% of the score)")
    L.append(f"  Soft skills : {res['soft']:>3}%   (counts {int(WEIGHT_SOFT*100)}%)")
    L.append(f"  Basics      : {res['basics']:>3}%   (counts {int(WEIGHT_BASICS*100)}%)")

    for title, rows in (("HARD SKILLS", res["hard_rows"]), ("SOFT SKILLS", res["soft_rows"])):
        miss = [r for r in rows if r["status"] == "missing"]
        part = [r for r in rows if r["status"] == "partial"]
        hit = [r for r in rows if r["status"] == "match"]
        L.append("")
        L.append(f"{title}: {len(hit)} matched, {len(part)} indirect, {len(miss)} missing")
        head = f"    {'':<44} {'Posting':>7} {'Resume':>7}"
        if miss:
            L.append("  Missing (most important first):")
            L.append(head)
            L.append(table(miss))
        if part:
            L.append("  Shown only indirectly, so not counted (add the exact words if true):")
            L.append(head)
            L.append(table(part))
        if hit and show_matched:
            L.append("  Matched:")
            L.append(head)
            L.append(table(hit))

    ex = res["other_terms"]
    if ex:
        miss = [r for r in ex if r["status"] == "missing"]
        hit = [r for r in ex if r["status"] == "match"]
        L.append("")
        L.append(f"OTHER TERMS IN THE POSTING (not in the skill lists): {len(hit)} matched, {len(miss)} missing")
        L.append("  " + ", ".join(f"{r['term']} {'OK' if r['status']=='match' else 'missing'}" for r in hit + miss))

    L.append("")
    L.append(f"BASICS (job title looked for: \"{res['title']}\")")
    for c in res["basics_checks"]:
        L.append(f"    [{'x' if c['ok'] else ' '}] {c['check']}")
    L.append("")
    L.append("Only add a missing skill if it is true for you.")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser(description="Score a resume against a job posting (hard and soft skills).")
    ap.add_argument("resume", nargs="?", help="resume file (.txt, .docx, .pdf), a Google Doc link, or - to paste")
    ap.add_argument("posting", nargs="?", help="job posting file (.txt, .docx, .pdf), or - to paste")
    ap.add_argument("--title", help="job title to look for on the resume (default: first line of the posting)")
    ap.add_argument("--missing-only", action="store_true", help="hide matched skills")
    ap.add_argument("--json", action="store_true", help="print the result as JSON")
    a = ap.parse_args()

    resume = read_input(a.resume, "RESUME")
    posting = read_input(a.posting, "JOB POSTING")
    if not resume.strip() or not posting.strip():
        sys.exit("The resume or the posting is empty.")
    res = analyse(resume, posting, a.title)
    if a.json:
        print(json.dumps(res, indent=2))
    else:
        print(report(res, show_matched=not a.missing_only))


if __name__ == "__main__":
    main()
