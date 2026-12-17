export type CheckStatus = "ok" | "warn" | "fail" | "info";

export interface CheckItem {
  status: CheckStatus;
  text: string;
}

export interface CheckGroup {
  name: string;
  about: string;
  items: CheckItem[];
}

export interface DocxFormat {
  fonts: string[];
  sizes: number[]; // in points
  tables: number;
  images: number;
  headerText: boolean;
  footerText: boolean;
  justified: boolean;
  marginsIn: number[] | null; // top, right, bottom, left in inches
  page: "letter" | "a4" | "other" | null;
}

export interface PdfFormat {
  pages: number;
  page: "letter" | "a4" | "other" | null;
  fonts: string[];
}

export interface ResumeFile {
  name: string;
  kind: "pdf" | "docx" | "txt" | "paste";
  text: string;
  docx?: DocxFormat;
  pdf?: PdfFormat;
}
