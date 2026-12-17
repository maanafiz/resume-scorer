# Resume scorer

Scores a resume against a job posting, the way Jobscan does: an overall match %, then hard skills and soft skills, each with what matched and what is missing, and how often each term shows up in the posting and in the resume.

It runs on your own computer with plain Python 3. Nothing is sent anywhere, and it needs no account.


## Web app

The `web/` folder has a web version with the full report: skills tables, searchability, recruiter tips, formatting checks and highlighted text. It uses the same scoring as `scorer.py`. See [web/README.md](web/README.md).

## Run it

1. Install Python 3 if you don't have it (python.org). On a Mac it is usually there already.
2. Put this `resume-scorer` folder anywhere, for example in Downloads.
3. Open a terminal in that folder (Mac: Terminal, then type `cd ` and drag the folder in; Windows: open the folder, type `cmd` in the address bar).
4. Save the job posting as a text file, for example `posting.txt`.
5. Run:

```
python3 scorer.py my-resume.docx posting.txt
```

On Windows, type `python` instead of `python3`.

## Ways to give it the resume and posting

- **A .txt or .docx file:** pass the file name, as above.
- **A Google Doc:** in Google Docs, choose File > Download > Microsoft Word (.docx) or Plain text (.txt), then pass that file.
- **A PDF:** run `python3 -m pip install pypdf` once, then pass the .pdf file.
- **Paste instead:** run `python3 scorer.py` with nothing after it. Paste the resume, type `END` on its own line, then paste the posting and type `END` again.

## Useful options

- `--title "Senior Software Developer"` sets the job title to look for on your resume. Without it, the first line of the posting is used.
- `--company "Electronic Arts (EA)"` keeps the company's name and short forms out of the keywords.
- `--missing-only` hides what already matched.
- `--json` prints the result for other tools.

## How the score works

- **Hard skills (60%):** technical skills, tools and methods. A skill named more often in the posting counts more, and you get less credit if the resume names it fewer times than the posting does.
- **Soft skills (10%):** communication, leadership, collaboration and similar.
- **Basics (30%):** job title on the resume, email, phone, and Experience, Education and Skills sections.

Sections about the company, pay or benefits ("About Electronic Arts", "Pay ranges") are left out when picking keywords, until a heading about the job comes back. Each skill is shown the way the posting writes it.

Words mean the same thing across spellings, so ".NET Core" and "ASP.NET Core", or "SQL Server" and "MSSQL", count as one skill. A skill your resume only shows indirectly (Redis, when the posting asks for "caching") is listed but not counted, because Jobscan wants the exact words.

The skill lists live in `skills.py`. To add a skill, copy a line there and change the name and spellings.

## How close it is to Jobscan

Tested on four Jobscan scans from December 2026, using the resume versions that were scanned (retuned Dec 17 after the keyword fixes):

| Job | This tool | Jobscan |
|---|---|---|
| Staples | 63% | 60% |
| Emburse | 62% | 57% |
| Geotab | 57% | 57% |
| Phreesia | 63% | 64% |

On average it lands within about 2 points. All four scored in the 55 to 65 range, so it is less sure on low matches. Four scans is a small test, so expect it to be off by more on some postings. To re-check with new scans, add them to the `calibration` folder and run `python3 calibrate.py`.

Only add a missing skill to your resume if it is true for you.
