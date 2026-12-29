import type { Severity } from './finding.ts';

/**
 * A submission pack (ADR 0047): one venue's author guidelines as data.
 * check-pack.ts turns it into a report. A pack says where its rules come
 * from and when they were read, because venues change them. Pure.
 */
export interface SubmissionPack {
  id: string;
  /** As the report names it: "Ready for ICLR 2027". */
  name: string;
  group: PackGroup;
  /**
   * The venue's own page with these rules, shown with the report, and when
   * it was read: "December 2026". A tender's rules are in its documents.
   */
  url?: string;
  read?: string;
  /** How this venue takes a submission, in a sentence or two. */
  upload: string;
  class?: { name: string; severity: Severity; message: string };
  style?: StyleRule;
  abstract?: {
    maxWords?: number;
    /** How bad a longer one is. */
    over: Severity;
    why: string;
  };
  /** Asked for, with the most there can be where the venue says. */
  keywords?: { max?: number };
  highlights?: { min: number; max: number; maxCharacters: number };
  sections: SectionRule[];
  pages?: PageRule;
  /** The type and margins the funder asks for. */
  format?: FormatRule;
  /** Costs are explained in this section (budget.ts). */
  budget?: RegExp;
  /** The compliance matrix is checked (src/tender/). */
  compliance?: boolean;
  /** What else to send, or to know, said in the report. */
  notes?: string[];
  figures?: { minDpi: number };
  /** Reviewed without the authors' names. */
  anonymous?: boolean;
  /** Editors here expect a letter. */
  coverLetter: boolean;
}

export type PackGroup = 'Journals' | 'Conferences' | 'Grants' | 'Tenders';

/** A style file the venue supplies, which this app can't lay out. */
export interface StyleRule {
  /** Any year's: /^icml20\d\d$/. */
  family: RegExp;
  /** This one's: "icml2027". */
  package: string;
  /** Options or commands that print the authors' names. */
  reveals?: string[];
  /** The option without which it prints them. */
  hides?: string;
  /** The preview has the venue's page, made from the numbers it publishes. */
  shown?: boolean;
}

export interface SectionRule {
  /** As the venue calls it. */
  name: string;
  /** Titles that count as it. */
  match: RegExp;
  /** An environment that does as well (NeurIPS's ack). */
  env?: string;
  missing: Severity;
  /** What it is for, in a sentence. */
  why: string;
  /** LaTeX to start it with. Without one, the report only says it's missing. */
  text?: string;
  maxWords?: number;
  maxCharacters?: number;
  maxSentences?: number;
  /** Measured on the page, as maxLines is (measure.ts). */
  maxPages?: number;
  maxLines?: number;
  /** The section it must be inside. */
  within?: RegExp;
  /** The \bibliography after it counts as part of it. */
  references?: boolean;
  /** Why it can't have web addresses. */
  noLinks?: string;
  /**
   * The limit differs from call to call, so the author writes it under the
   * heading (limits.ts), and the report says when nobody has.
   */
  ownLimit?: boolean;
}

export interface FormatRule {
  /** The \documentclass size, at least. */
  minFont?: 10 | 11 | 12;
  /** Inches from the edge of the paper to the text, at least. */
  margins?: { top?: number; right?: number; bottom?: number; left?: number };
  paper?: 'a4paper' | 'letterpaper';
  maxLinesPerInch?: number;
  /** The funder numbers the pages itself. */
  noPageNumbers?: string;
  why: string;
}

export interface PageRule {
  max: number;
  /** Titles of \section's that don't count, besides the references. */
  free?: RegExp;
  /**
   * The venue's own page, when its style file sets one: the pages are then
   * an estimate. Without it, the app's PDF is what is submitted.
   */
  layout?: PageLayout;
}

/** Lengths in inches and TeX points. */
export interface PageLayout {
  columns: 1 | 2;
  columnWidth: number;
  textHeight: number;
  fontSize: 10 | 11 | 12;
  leading: number;
  /**
   * How wide the venue's typeface runs beside Computer Modern, which the app
   * measures with.
   */
  fontWidth: number;
}

/** How long the document is, laid out in pages (measure.ts). */
export interface Measured {
  pages: number;
  /** Footnotes are collected at the end (ADR 0003): their length in pages. */
  footnotes: number;
  /** Each \section, the front matter first (title ''), and where it ends. */
  sections: { title: string; end: number }[];
  /** Every heading down to \subsubsection, and what is under it. */
  headings?: MeasuredHeading[];
}

export interface MeasuredHeading {
  /** 1 for \section. */
  level: number;
  title: string;
  /** Pages from the start of the document. */
  start: number;
  end: number;
  /** Lines of text, the headings left out. */
  lines: number;
}
