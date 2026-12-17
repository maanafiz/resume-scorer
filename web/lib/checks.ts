// Report checks beyond the skill match: searchability, recruiter tips and formatting.
// These explain the resume; only the job title and section checks feed the score
// (through `basics` in scorer.ts), so the calibration against Jobscan stays as it was.
import type { CheckGroup, CheckItem, ResumeFile } from "./types";
import { normalize } from "./scorer";

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const MONTH_DATE = `(?:${MONTH}\\s+\\d{4}|\\d{1,2}\\s*/\\s*\\d{4})`;
const ANY_DATE = `(?:${MONTH_DATE}|\\d{4})`;
const END = `(?:${ANY_DATE}|present|current|now|today)`;
const RANGE = new RegExp(`(${ANY_DATE})\\s*(?:-|–|—|to|until)\\s*(${END})`, "gi");

function lines(text: string) {
  return text.split(/\n/).map((l) => l.trim());
}

function findHeading(text: string, words: string[]) {
  const rx = new RegExp(`^(?:[A-Za-z&/ ]{0,25}\\s)?(?:${words.join("|")})\\b[A-Za-z &/]{0,25}:?$`, "i");
  return lines(text).some((l) => l.length <= 40 && rx.test(l));
}

function section(text: string, start: string[], stops: string[]) {
  const ls = text.split("\n");
  const isHead = (l: string, words: string[]) =>
    l.trim().length <= 40 && new RegExp(`^(?:[A-Za-z&/ ]{0,25}\\s)?(?:${words.join("|")})\\b`, "i").test(l.trim());
  let i = ls.findIndex((l) => isHead(l, start));
  if (i < 0) return "";
  const out: string[] = [];
  for (i = i + 1; i < ls.length; i++) {
    if (isHead(ls[i], stops) && ls[i].trim() === ls[i].trim().toUpperCase() && /[A-Z]/.test(ls[i])) break;
    out.push(ls[i]);
  }
  return out.join("\n");
}

const EXP_WORDS = ["professional experience", "work experience", "experience", "employment history", "work history", "employment"];
const STOP_WORDS = ["education", "projects", "skills", "technical skills", "certifications", "awards", "publications", "volunteer", "references", "languages", "interests"];

const LEVELS: [number, string, RegExp][] = [
  [4, "doctorate", /\b(ph\.?\s?d|doctorate|doctoral)\b/i],
  [3, "master's degree", /\b(master'?s?|m\.?\s?sc|m\.?a\.?sc|masc|m\.?eng|mba|m\.s\.)\b/i],
  [2, "bachelor's degree", /\b(bachelor'?s?|b\.?\s?sc|b\.?eng|b\.s\.|b\.a\.|undergraduate degree|university degree|four[- ]year degree)\b/i],
  [1, "college diploma", /\b(diploma|associate'?s? degree|college)\b/i],
];

function degreeLevels(text: string) {
  return LEVELS.filter(([, , rx]) => rx.test(text));
}

function yearsRequired(posting: string): number | null {
  const rx = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?\+?\s*years?/gi;
  let best: number | null = null;
  for (const sentence of posting.split(/[.\n;•]/)) {
    if (!/experience|developing|building|working|professional/i.test(sentence)) continue;
    let m: RegExpExecArray | null;
    rx.lastIndex = 0;
    while ((m = rx.exec(sentence))) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 20) best = best === null ? n : Math.max(best, n);
    }
  }
  return best;
}

function yearsOnResume(resume: string): number | null {
  const stated = [...resume.matchAll(/(\d{1,2})\s*\+?\s*years?(?:\s+of)?\s+(?:professional\s+|hands-on\s+|industry\s+)?(?:experience|building|developing|working|in\b)/gi)]
    .map((m) => parseInt(m[1], 10))
    .filter((n) => n <= 40);
  if (stated.length) return Math.max(...stated);
  const now = new Date().getFullYear();
  let first = Infinity;
  let last = -Infinity;
  for (const m of resume.matchAll(RANGE)) {
    const y1 = parseInt((m[1].match(/\d{4}/) ?? ["0"])[0], 10);
    const end = m[2].match(/\d{4}/);
    const y2 = end ? parseInt(end[0], 10) : now;
    if (y1 > 1970 && y1 <= now) {
      first = Math.min(first, y1);
      last = Math.max(last, y2);
    }
  }
  return Number.isFinite(first) ? Math.max(0, last - first) : null;
}

const CLICHES = [
  "team player", "hard worker", "hardworking", "hard-working", "go-getter", "self-starter", "self starter",
  "results-driven", "results driven", "detail-oriented", "detail oriented", "think outside the box",
  "synergy", "go-to person", "proven track record", "dynamic", "passionate", "motivated", "rockstar",
  "ninja", "guru", "best of breed", "value add", "thought leader", "strategic thinker", "people person",
  "responsible for", "duties included", "references available upon request", "excellent communication skills",
];

function measurable(resume: string) {
  const ls = lines(resume).filter((l) => l.length > 25);
  const rx = /(\d+(?:\.\d+)?\s?%|\$\s?\d|\d+(?:\.\d+)?\s?(?:k|m|tb|gb|x)\b|\b\d{1,3}(?:,\d{3})+\b|\b\d+\+?\s+(?:users|customers|stores|orders|engineers|developers|people|clients|products|services|applications|apps|teams|projects|countries|vms|servers|requests|transactions|records|hours|days|weeks|months|members|reports|pages|tickets|meals)\b|\b(?:cut|reduced|increased|improved|saved|grew|boosted|raised|lowered|decreased)\b[^.]*\b\d+)/i;
  return ls.filter((l) => rx.test(l)).length;
}

function item(status: CheckItem["status"], text: string): CheckItem {
  return { status, text };
}

/** The part above the first experience heading: name, headline and summary. */
function topPart(text: string): string {
  const ls = text.split("\n");
  const rx = new RegExp(`^(?:[A-Za-z&/ ]{0,25}\\s)?(?:${EXP_WORDS.join("|")})\\b[A-Za-z &/]{0,25}:?$`, "i");
  const i = ls.findIndex((l) => l.trim().length <= 40 && rx.test(l.trim()));
  return (i > 0 ? ls.slice(0, i) : ls.slice(0, 15)).join("\n");
}

/** Lower case, one space, and any dash or slash with even spacing, so "Developer – II" matches "Developer-II". */
const flat = (s: string) =>
  normalize(s)
    .replace(/\u2212/g, "-")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*([-/])\s*/g, " $1 ")
    .trim();

function titleItem(text: string, title: string): CheckItem {
  const t = flat(title);
  if (!t) return item("info", "No job title was given, so this wasn't checked.");
  if (flat(topPart(text)).includes(t)) return item("ok", `"${title}" is in your headline or summary.`);
  if (flat(text).includes(t)) return item("warn", `"${title}" is on your resume, but not in your headline or summary. Put it at the top if it fits.`);
  return item("fail", `"${title}" isn't on your resume. If it fits your background, use it in your headline or summary.`);
}

/** Flags dates written in more than one way, such as "Jan 2021" next to "March 2022" or "03/2023". */
function dateStyleItems(text: string): CheckItem[] {
  const styles = new Map<string, string>();
  const note = (k: string, ex: string) => {
    if (!styles.has(k)) styles.set(k, ex);
  };
  for (const m of text.matchAll(new RegExp(`\\b(${MONTH})\\s+(\\d{4})\\b`, "gi"))) {
    const w = m[1].replace(".", "").toLowerCase();
    if (w === "may") continue;
    note(w.length <= 4 && !["june", "july"].includes(w) ? "short month" : "full month", m[0]);
  }
  for (const m of text.matchAll(/(?<![\d/])(\d{1,2})\s*\/\s*(\d{4})\b/g)) if (+m[1] >= 1 && +m[1] <= 12) note("number", m[0]);
  const ends = new Set([...text.matchAll(/[-–—]\s*(present|current|now|today)\b/gi)].map((m) => m[1].toLowerCase()));
  const out: CheckItem[] = [];
  if (styles.size > 1)
    out.push(item("warn", `Dates are written ${styles.size} ways (${[...styles.values()].map((v) => `"${v}"`).join(", ")}). Pick one style, such as "Mar 2021", for every date.`));
  else if (styles.size === 1) out.push(item("ok", "Every date is written the same way."));
  if (ends.size > 1) out.push(item("warn", `Current roles end with different words (${[...ends].join(", ")}). Use one, such as "Present".`));
  return out;
}

const sample = (c = "") => (c.length === 1 ? `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}` : `"${c}"`);

/** What an applicant tracking system gets when it pulls plain text out of the file. */
export function readTest(resume: ResumeFile): CheckGroup | null {
  if (resume.kind !== "pdf" && resume.kind !== "docx") return null;
  const text = normalize(resume.text);
  const ls = lines(text).filter(Boolean);
  const items: CheckItem[] = [];

  const odd = text.match(/[\uFFFD\uE000-\uF8FF\uFB00-\uFB06]|\(cid:\d+\)/g) ?? [];
  items.push(
    odd.length
      ? item("fail", `${odd.length} character${odd.length > 1 ? "s" : ""} came out garbled (such as ${sample(odd[0])}). This usually comes from special bullets, icons or fonts. Use plain bullets and a standard font.`)
      : item("ok", "All characters came out clean."),
  );

  const spaced = text.match(/(?:^|\s)(?:[A-Za-z] ){4,}[A-Za-z](?=\s|$)/m);
  const glued = ls.filter((l) => /[A-Za-z]{28,}/.test(l.replace(/https?:\/\/\S+|\S+@\S+/g, "")));
  if (spaced) items.push(item("fail", `Some words came out letter by letter ("${spaced[0].trim().slice(0, 24)}"). Remove letter spacing from that text.`));
  else if (glued.length) items.push(item("warn", `Some words ran together ("${glued[0].match(/[A-Za-z]{28,}/)![0].slice(0, 30)}"). Check the spacing in that line.`));
  else items.push(item("ok", "Words came out with normal spacing."));

  const first = ls[0] ?? "";
  const top = ls.slice(0, 10).join("\n");
  const looksName = /^[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){1,4}$/.test(first.trim());
  items.push(looksName ? item("ok", `Your name came out first ("${first.trim()}").`) : item("warn", `The first line read is "${first.slice(0, 40)}", not your name. Keep your name as plain text at the very top.`));
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.test(top);
  const phone = /\+?\d[\d\s().-]{8,}\d/.test(top);
  items.push(
    email && phone
      ? item("ok", "Your email and phone came out at the top.")
      : item("warn", `Your ${!email && !phone ? "email and phone" : !email ? "email" : "phone"} didn't come out near the top. It may sit in a header, text box or column the system skips.`),
  );

  const heads: [string, string[]][] = [
    ["Experience", EXP_WORDS],
    ["Education", ["education"]],
    ["Skills", ["skills", "technical skills", "core skills", "core competencies"]],
  ];
  const lost = heads.filter(([, w]) => !findHeading(text, w) && new RegExp(`\\b(?:${w.join("|")})\\b`, "i").test(text)).map(([n]) => n);
  items.push(lost.length ? item("warn", `The ${lost.join(", ")} heading${lost.length > 1 ? "s" : ""} didn't come out on a line of ${lost.length > 1 ? "their" : "its"} own, so a system may not find ${lost.length > 1 ? "those sections" : "that section"}.`) : item("ok", "Section headings came out on lines of their own."));

  const split = text.match(new RegExp(`\\b${MONTH}\\s*\\n\\s*\\d{4}\\b`, "i"));
  const ranges = [...text.matchAll(RANGE)].length;
  items.push(
    split
      ? item("warn", `A date was split across two lines ("${split[0].replace(/\s+/g, " ")}"). Keep each date on one line.`)
      : ranges
        ? item("ok", `${ranges} date range${ranges > 1 ? "s" : ""} came out whole.`)
        : item("fail", "No date ranges came out. Dates in a table, text box or header may be lost."),
  );

  return {
    name: "ATS read test",
    about: "The text a tracking system pulls out of your file, checked for what often goes wrong.",
    items,
  };
}

export function searchability(resume: ResumeFile, title: string, posting: string): CheckGroup[] {
  const text = normalize(resume.text);
  const head = lines(text).slice(0, 8).join("\n");
  const groups: CheckGroup[] = [];

  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text);
  const hasPhone = /\+?\d[\d\s().-]{8,}\d/.test(text);
  const hasPlace =
    /\b[A-Z][A-Za-z.'\- ]{1,30},\s*(?:[A-Z]{2}|Ontario|Quebec|Alberta|Manitoba|Saskatchewan|Newfoundland|Nova Scotia|New Brunswick|British Columbia|Canada|USA|United States)\b/.test(head) ||
    /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/.test(head) ||
    /\b\d{5}(?:-\d{4})?\b/.test(head);
  groups.push({
    name: "Contact information",
    about: "Recruiters filter candidates by location and need a way to reach you.",
    items: [
      hasPlace ? item("ok", "Your city and province or state are near the top.") : item("fail", "Add your city and province or state near your name. Many searches filter by location."),
      hasEmail ? item("ok", "Your email address is there.") : item("fail", "Add an email address."),
      hasPhone ? item("ok", "Your phone number is there.") : item("fail", "Add a phone number."),
    ],
  });

  const exp = findHeading(text, EXP_WORDS);
  const edu = findHeading(text, ["education", "academic background", "education & training"]);
  const skills = findHeading(text, ["skills", "technical skills", "core skills", "core competencies", "technologies"]);
  groups.push({
    name: "Section headings",
    about: "Applicant tracking systems look for standard headings to split your resume into parts.",
    items: [
      exp ? item("ok", "There's a work experience section.") : item("fail", "Use a standard heading such as Experience or Work Experience."),
      edu ? item("ok", "There's an education section.") : item("fail", "Add an Education section with a standard heading."),
      skills ? item("ok", "There's a skills section.") : item("warn", "A Skills section helps keyword search find you."),
    ],
  });

  groups.push({
    name: "Job title match",
    about: "Recruiters often search by the exact job title, and the top of the resume is read first.",
    items: [titleItem(text, title)],
  });

  const expText = section(text, EXP_WORDS, STOP_WORDS) || text;
  const ranges = [...expText.matchAll(RANGE)];
  const monthRx = new RegExp(`^${MONTH_DATE}$`, "i");
  const yearOnly = ranges.filter((m) => !monthRx.test(m[1].trim()));
  groups.push({
    name: "Date formatting",
    about: "Clear start and end dates, written one way, let a system work out how long you held each role.",
    items: [
      ranges.length === 0
        ? item("fail", "No date ranges were found in your experience. Use a format like \"March 2021 – Present\" or \"03/2021 – 05/2024\".")
        : yearOnly.length
          ? item("warn", `${yearOnly.length} of ${ranges.length} date ranges give only the year. Add the month so each role's length is clear.`)
          : item("ok", ranges.length === 1 ? "Your date range uses month and year." : ranges.length === 2 ? "Both date ranges in your experience use month and year." : `All ${ranges.length} date ranges in your experience use month and year.`),
      ...dateStyleItems(text),
    ],
  });

  const req = degreeLevels(posting);
  const have = degreeLevels(text);
  const reqLevel = req.length ? Math.min(...req.map((r) => r[0])) : 0;
  const haveLevel = have.length ? Math.max(...have.map((r) => r[0])) : 0;
  const reqName = req.find((r) => r[0] === reqLevel)?.[1];
  groups.push({
    name: "Education match",
    about: "Some systems screen out applicants who don't meet the listed education.",
    items: [
      !reqLevel
        ? item("info", "The posting doesn't name a required degree.")
        : haveLevel >= reqLevel
          ? item("ok", `The posting asks for a ${reqName}, and your education meets it.`)
          : haveLevel
            ? item("warn", `The posting asks for a ${reqName}. Your resume shows a lower level, so check the wording of your degree.`)
            : item("fail", `The posting asks for a ${reqName}, and no degree was found on your resume.`),
    ],
  });

  const fileItems: CheckItem[] = [];
  if (resume.kind === "pdf") fileItems.push(item("warn", "PDF: most systems read it well, but a .docx is the safest choice and allows formatting checks."));
  else if (resume.kind === "docx") fileItems.push(item("ok", "Word (.docx) is read reliably by applicant tracking systems."));
  else fileItems.push(item("info", "Pasted text: file checks were skipped."));
  if (resume.kind === "pdf" || resume.kind === "docx" || resume.kind === "txt") {
    const base = resume.name.replace(/\.[^.]+$/, "");
    fileItems.push(
      /[^A-Za-z0-9 _.\-()]/.test(base)
        ? item("warn", "The file name has special characters, which some systems handle badly.")
        : item("ok", "The file name has no special characters."),
    );
    fileItems.push(
      base.length > 60
        ? item("warn", "The file name is long. Something like Firstname_Lastname_Resume reads better.")
        : item("ok", "The file name is short and readable."),
    );
  }
  if (resume.kind === "pdf" && text.replace(/\s/g, "").length < 300)
    fileItems.push(item("fail", "Very little text could be read from this PDF. It may be a scanned image, which applicant tracking systems can't read."));
  groups.push({ name: "File type", about: "How your file itself is read.", items: fileItems });

  return groups;
}

export function recruiterTips(resumeText: string, posting: string, title: string): CheckGroup[] {
  const text = normalize(resumeText);
  const groups: CheckGroup[] = [];

  const hasSummary = findHeading(text, ["summary", "professional summary", "profile", "professional profile", "objective", "about me", "career summary"]);
  groups.push({
    name: "Summary",
    about: "A short summary gives a recruiter the headline in seconds.",
    items: [hasSummary ? item("ok", "There's a summary section.") : item("warn", "Add a short summary at the top that matches this role.")],
  });

  const need = yearsRequired(posting);
  const have = yearsOnResume(text);
  const junior = /\b(junior|intern|entry[- ]level|new grad|graduate|co-?op|associate)\b/i.test(title);
  let lvl: CheckItem;
  if (need === null) lvl = item("info", "The posting doesn't state a number of years of experience.");
  else if (have === null) lvl = item("warn", `The posting asks for ${need}+ years. Your resume doesn't make your years of experience clear.`);
  else if (have + 1 < need) lvl = item("warn", `The posting asks for ${need}+ years, and your resume shows about ${have}.`);
  else if (junior && have >= need + 6) lvl = item("warn", `This reads as a junior role, and your resume shows about ${have} years. Make sure the level fits what you want.`);
  else lvl = item("ok", `The posting asks for ${need}+ years, and your resume shows about ${have}.`);
  groups.push({ name: "Job level match", about: "Recruiters compare your years of experience with the role's level.", items: [lvl] });

  const n = measurable(text);
  groups.push({
    name: "Measurable results",
    about: "Numbers show the size of what you did.",
    items: [
      n >= 5
        ? item("ok", `${n} lines show measurable results.`)
        : n > 0
          ? item("warn", `Only ${n === 1 ? "1 line shows" : `${n} lines show`} measurable results. Aim for at least 5, such as users, money saved or time cut.`)
          : item("fail", "No measurable results were found. Add numbers such as users, money saved or time cut."),
    ],
  });

  const low = text.toLowerCase();
  const found = CLICHES.filter((c) => new RegExp(`\\b${c.replace(/[-]/g, "[- ]")}\\b`, "i").test(low));
  groups.push({
    name: "Resume tone",
    about: "Overused phrases take space without telling the reader anything.",
    items: [
      found.length
        ? item("warn", `Consider replacing these overused phrases: ${found.map((f) => `"${f}"`).join(", ")}.`)
        : item("ok", "No overused phrases or buzzwords were found."),
    ],
  });

  const web = /linkedin\.com\/in\/|github\.com\/|gitlab\.com\/|https?:\/\/|www\.[a-z0-9-]+\.[a-z]{2,}/i.test(text);
  groups.push({
    name: "Web presence",
    about: "A LinkedIn profile or portfolio link lets recruiters see more.",
    items: [web ? item("ok", "There's a link to your LinkedIn, portfolio or other profile.") : item("warn", "Add your LinkedIn profile or a portfolio link.")],
  });

  const words = (text.match(/[A-Za-z0-9][A-Za-z0-9'+#.\-]*/g) ?? []).length;
  groups.push({
    name: "Word count",
    about: "Most strong resumes run 400 to 1,000 words.",
    items: [
      words > 1000
        ? item("warn", `Your resume has ${words} words. Over 1,000 tends to bury the key points.`)
        : words < 350
          ? item("warn", `Your resume has ${words} words, which may be too thin to show your experience.`)
          : item("ok", `Your resume has ${words} words, a good length.`),
    ],
  });
  return groups;
}

function fontItems(fonts: string[]): CheckItem[] {
  const out: CheckItem[] = [];
  if (fonts.length === 0) return out;
  out.push(
    fonts.length <= 2
      ? item("ok", `You use ${fonts.length} font${fonts.length > 1 ? "s" : ""}: ${fonts.join(", ")}.`)
      : item("warn", `You use ${fonts.length} fonts (${fonts.join(", ")}). One or two reads cleaner.`),
  );
  const safe = /arial|calibri|helvetica|georgia|garamond|cambria|times|verdana|tahoma|open sans|roboto|lato|inter|aptos|segoe|source sans|noto sans|liberation|carlito|trebuchet|book antiqua|palatino/i;
  const odd = fonts.filter((f) => !safe.test(f));
  if (odd.length) out.push(item("warn", `${odd.join(", ")} may not be a standard font. Standard fonts read reliably everywhere.`));
  return out;
}

export function formatting(resume: ResumeFile): CheckGroup[] {
  const groups: CheckGroup[] = [];
  const rt = readTest(resume);
  if (rt) groups.push(rt);
  if (resume.docx) {
    const d = resume.docx;
    const fi = fontItems(d.fonts);
    if (d.sizes.length) {
      const min = Math.min(...d.sizes);
      fi.push(min >= 10 ? item("ok", `The smallest text is ${min} pt, which is easy to read.`) : item("warn", `Some text is ${min} pt. Keep body text at 10 pt or larger.`));
    }
    groups.push({ name: "Fonts", about: "Simple, standard type is easiest for people and systems to read.", items: fi.length ? fi : [item("info", "No font details were found.")] });
    groups.push({
      name: "Layout",
      about: "Some systems lose text inside tables and images.",
      items: [
        d.tables ? item("warn", `Your resume has ${d.tables} table${d.tables > 1 ? "s" : ""}. Some systems read table cells out of order.`) : item("ok", "No tables."),
        d.images ? item("warn", `Your resume has ${d.images} image${d.images > 1 ? "s" : ""}. Systems can't read text inside images, and photos are best left off in North America.`) : item("ok", "No images."),
        d.justified ? item("warn", "Some text is justified. Left-aligned text is easier to scan.") : item("ok", "Text is left-aligned."),
      ],
    });
    const ps: CheckItem[] = [];
    ps.push(d.headerText ? item("warn", "There's text in the page header. Some systems skip headers, so keep your name and contact details in the body.") : item("ok", "Nothing important is in the page header."));
    ps.push(d.footerText ? item("warn", "There's text in the page footer, which some systems skip.") : item("ok", "Nothing important is in the page footer."));
    if (d.marginsIn) {
      const bad = d.marginsIn.filter((m) => m < 0.45 || m > 1.05);
      ps.push(bad.length ? item("warn", `Margins are ${d.marginsIn.map((m) => m.toFixed(2)).join(", ")} inches. Between 0.5 and 1 inch works best.`) : item("ok", "Margins are between 0.5 and 1 inch."));
    }
    if (d.page) ps.push(d.page === "other" ? item("warn", "The page size isn't Letter or A4.") : item("ok", `The page size is ${d.page === "a4" ? "A4" : "Letter"}.`));
    groups.push({ name: "Page setup", about: "Standard pages print and convert cleanly.", items: ps });
  } else if (resume.pdf) {
    const p = resume.pdf;
    const fi = fontItems(p.fonts);
    groups.push({
      name: "Fonts",
      about: "Simple, standard type is easiest for people and systems to read.",
      items: fi.length ? fi : [item("info", "Font names couldn't be read from this PDF.")],
    });
    groups.push({
      name: "Page setup",
      about: "Standard pages print and convert cleanly.",
      items: [
        p.pages <= 2 ? item("ok", `${p.pages} page${p.pages > 1 ? "s" : ""}.`) : item("warn", `${p.pages} pages. Two pages is usually the most a recruiter reads.`),
        p.page === "other" ? item("warn", "The page size isn't Letter or A4.") : p.page ? item("ok", `The page size is ${p.page === "a4" ? "A4" : "Letter"}.`) : item("info", "Page size unknown."),
      ],
    });
    groups.push({
      name: "Layout",
      about: "Tables, images, headers and margins can't be checked inside a PDF.",
      items: [item("info", "Upload the .docx version for checks on tables, images, headers, footers and margins.")],
    });
  } else {
    groups.push({ name: "Formatting", about: "Formatting needs a file.", items: [item("info", "Upload a .docx or PDF to check fonts, layout and page setup.")] });
  }
  return groups;
}

export function issueCount(groups: CheckGroup[]) {
  return groups.reduce((n, g) => n + g.items.filter((i) => i.status === "warn" || i.status === "fail").length, 0);
}
