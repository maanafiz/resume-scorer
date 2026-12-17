// Reads a resume file in the browser. The file never leaves the device.
import JSZip from "jszip";
import type { DocxFormat, PdfFormat, ResumeFile } from "./types";

function pageKind(w: number, h: number): "letter" | "a4" | "other" {
  const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
  const [x, y] = w < h ? [w, h] : [h, w];
  if (near(x, 612, 6) && near(y, 792, 6)) return "letter";
  if (near(x, 595, 6) && near(y, 842, 6)) return "a4";
  return "other";
}

function xmlText(xml: string): string {
  // Turns paragraph ends into new lines and drops the tags.
  let t = xml.replace(/<\/w:p>/g, "\n").replace(/<w:tab\/>/g, "\t").replace(/<[^>]+>/g, "");
  for (const [a, b] of [["&amp;", "&"], ["&lt;", "<"], ["&gt;", ">"], ["&quot;", '"'], ["&apos;", "'"]])
    t = t.split(a).join(b);
  return t;
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : null;
}

export async function readDocx(buf: ArrayBuffer): Promise<{ text: string; format: DocxFormat }> {
  const zip = await JSZip.loadAsync(buf);
  const doc = (await zip.file("word/document.xml")?.async("string")) ?? "";
  const styles = (await zip.file("word/styles.xml")?.async("string")) ?? "";
  const theme = (await zip.file("word/theme/theme1.xml")?.async("string")) ?? "";

  const themeFont = (kind: "minor" | "major") => {
    const m = theme.match(new RegExp(`<a:${kind}Font>\\s*<a:latin typeface="([^"]*)"`));
    return m ? m[1] : null;
  };
  const fonts = new Set<string>();
  const addFonts = (xml: string) => {
    for (const tag of xml.match(/<w:rFonts\b[^>]*>/g) ?? []) {
      const f = attr(tag, "w:ascii") ?? attr(tag, "w:hAnsi");
      if (f) fonts.add(f);
      const th = attr(tag, "w:asciiTheme");
      if (!f && th) {
        const tf = themeFont(th.startsWith("major") ? "major" : "minor");
        if (tf) fonts.add(tf);
      }
    }
  };
  addFonts(doc);
  const defaults = styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? "";
  addFonts(defaults);
  if (fonts.size === 0) {
    const tf = themeFont("minor");
    if (tf) fonts.add(tf);
  }

  // Only sizes of runs that hold text, plus the default size.
  const sizes = new Set<number>();
  for (const run of doc.match(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g) ?? []) {
    if (!/<w:t\b[^>]*>[^<]*\S/.test(run)) continue;
    const sz = run.match(/<w:sz w:val="(\d+)"/);
    if (sz) sizes.add(parseInt(sz[1], 10) / 2);
  }
  const defSz = defaults.match(/<w:sz w:val="(\d+)"/);
  if (sizes.size === 0 && defSz) sizes.add(parseInt(defSz[1], 10) / 2);

  const hfText = async (prefix: string) => {
    for (const name of Object.keys(zip.files)) {
      if (!new RegExp(`^word/${prefix}\\d*\\.xml$`).test(name)) continue;
      const t = xmlText((await zip.file(name)!.async("string")).replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, ""))
        .replace(/\bpage\b|\bof\b|\d+/gi, "")
        .trim();
      if (t) return true;
    }
    return false;
  };

  const justified = (doc.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []).some(
    (p) => /<w:jc w:val="both"/.test(p) && /<w:t\b[^>]*>[^<]*\S/.test(p),
  );
  const pgMar = doc.match(/<w:pgMar\b[^>]*>/)?.[0];
  const marginsIn = pgMar
    ? ["w:top", "w:right", "w:bottom", "w:left"].map((k) => parseInt(attr(pgMar, k) ?? "0", 10) / 1440)
    : null;
  const pgSz = doc.match(/<w:pgSz\b[^>]*>/)?.[0];
  const page = pgSz ? pageKind(parseInt(attr(pgSz, "w:w") ?? "0", 10) / 20, parseInt(attr(pgSz, "w:h") ?? "0", 10) / 20) : null;

  return {
    text: xmlText(doc),
    format: {
      fonts: [...fonts],
      sizes: [...sizes].sort((a, b) => a - b),
      tables: (doc.match(/<w:tbl>/g) ?? []).length,
      images: (doc.match(/<w:drawing>|<w:pict>/g) ?? []).length,
      headerText: await hfText("header"),
      footerText: await hfText("footer"),
      justified,
      marginsIn,
      page,
    },
  };
}

export async function readPdf(buf: ArrayBuffer): Promise<{ text: string; format: PdfFormat }> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf), { fontExtraProperties: true } as Parameters<typeof getDocumentProxy>[1]);
  const pages: string[] = [];
  const fonts = new Set<string>();
  let page: PdfFormat["page"] = null;
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    if (i === 1) {
      const [x0, y0, x1, y1] = p.view;
      page = pageKind(x1 - x0, y1 - y0);
    }
    const content = await p.getTextContent();
    let out = "";
    let lastY: number | null = null;
    for (const it of content.items as { str?: string; hasEOL?: boolean; transform?: number[]; fontName?: string }[]) {
      if (typeof it.str !== "string") continue;
      const y = it.transform ? it.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && out && !out.endsWith("\n")) out += "\n";
      out += it.str;
      if (it.hasEOL && !out.endsWith("\n")) out += "\n";
      if (y !== null) lastY = y;
    }
    pages.push(out);
    try {
      await p.getOperatorList();
      const styles = (content as { styles?: Record<string, unknown> }).styles ?? {};
      for (const key of Object.keys(styles)) {
        const obj = (p as unknown as { commonObjs: { has(k: string): boolean; get(k: string): { name?: string } } }).commonObjs;
        if (obj.has(key)) {
          const name = obj.get(key)?.name;
          if (name) fonts.add(cleanFont(name));
          continue;
        }
        const own = (p as unknown as { objs: { has(k: string): boolean; get(k: string): { name?: string } } }).objs;
        if (own.has(key)) {
          const name = own.get(key)?.name;
          if (name) fonts.add(cleanFont(name));
        }
      }
    } catch {
      /* font names are optional */
    }
  }
  return { text: pages.join("\n"), format: { pages: pdf.numPages, page, fonts: [...fonts] } };
}

function cleanFont(name: string): string {
  return name
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/[-,](Bold|Italic|BoldItalic|Regular|Oblique|BoldOblique|Light|Medium|Semibold|SemiBold)+$/i, "")
    .replace(/(PSMT|MT|PS)$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim();
}

export async function readResume(file: File): Promise<ResumeFile> {
  const name = file.name;
  const ext = name.toLowerCase().split(".").pop();
  const buf = await file.arrayBuffer();
  if (ext === "pdf") {
    const { text, format } = await readPdf(buf);
    return { name, kind: "pdf", text, pdf: format };
  }
  if (ext === "docx") {
    const { text, format } = await readDocx(buf);
    return { name, kind: "docx", text, docx: format };
  }
  if (ext === "txt" || ext === "md") return { name, kind: "txt", text: new TextDecoder().decode(buf).replace(/^\uFEFF/, "") };
  throw new Error("Use a PDF, Word (.docx) or text file.");
}
