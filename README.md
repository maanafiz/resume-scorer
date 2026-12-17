# Resume scorer

Scores a resume against a job posting, the way Jobscan does: an overall match %, hard and soft skills with what matched and what is missing, and checks on how an applicant tracking system reads the file.

There is one scoring engine, in `web/lib`. The website and the command line both call it, so they always give the same result.

- **Website:** https://resume-scorer-mocha.vercel.app (sign in with Google). The resume is read in the browser and never uploaded.
- **Command line:** `web/scripts/scan.ts`, below.

## Command line

Needs Node.js 20 or later.

```
cd web
npm install
npm run scan -- resume.pdf posting.txt --keywords keywords.txt --company "Emburse"
```

Options:

- `--keywords FILE` adds a keyword list for this posting (format below).
- `--title "Senior Software Developer"` sets the job title to look for. Without it, the list's `Title:` line is used, then the posting's first line.
- `--company "Name"` keeps the company's name and short forms out of the keywords.
- `--save-keywords added-keywords.csv` adds each keyword in the list to a CSV file for review later.
- `--missing-only` shows only what is missing or needs a fix.
- `--json` prints the full report.

## Keyword list

An optional list of the posting's keywords, written by reading the posting. Paste it in the website's "Add a keyword list" box, or pass it with `--keywords`.

```
Title: Senior Software Developer
Required hard: C#, ASP.NET Core, SQL Server, Azure DevOps | ADO
Preferred hard: Kubernetes
Required soft: communication
Preferred soft: mentoring
```

- `|` gives other spellings of one keyword.
- A keyword that is already a built-in skill uses that skill's spellings. A new one is matched as written, with plurals.
- A keyword the posting words differently is still counted once, so it shows as missing until the resume names it.
- The score formula doesn't change. Each listed skill shows a Required or Preferred tag, and an Added tag when it came from the list.

To see which listed keywords aren't built-in skills yet, most used first:

```
npm run keywords-review -- added-keywords.csv
```

## How the score works

- **Hard skills (60%):** tools, languages and methods. A skill named more often in the posting counts more, and you get less credit if the resume names it fewer times.
- **Soft skills (10%):** communication, leadership, collaboration and similar.
- **Basics (30%):** job title on the resume, email, phone, and Experience, Education and Skills sections.

Sections about the company, pay or benefits are left out when picking keywords. Spellings of one skill count together (".NET Core" and "ASP.NET Core"). A skill the resume only shows indirectly is listed but not counted, because Jobscan wants the exact words.

The skill lists live in `web/lib/skills.json`. To add a skill, copy an entry and change its name and spellings.

## Checks beyond the score

- **Job title:** whether the exact title is in the headline or summary.
- **ATS read test:** for a PDF or Word file, whether the text comes out clean: no garbled characters or letter-spaced words, name first, email and phone at the top, headings on their own lines, dates in one piece.
- **Dates:** month and year on every role, and one date style throughout.
- Contact details, sections, education, years of experience, measurable results, overused phrases, word count, fonts and page setup.

## How close it is to Jobscan

Tested on four Jobscan scans from December 2026:

| Job | This tool | Jobscan |
|---|---|---|
| Staples | 63% | 60% |
| Emburse | 62% | 57% |
| Geotab | 57% | 57% |
| Phreesia | 63% | 64% |

It lands within about 2 points on average, all in the 55 to 65 range, so it is less sure on low matches. To re-check with new scans: `npm run calibrate -- FOLDER`, where the folder holds `postings/<name>.txt`, `resumes/<name>.txt` and `jobscan.txt` (one line per job: name score).

Only add a missing skill to your resume if it is true for you.
