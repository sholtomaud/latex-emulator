/**
 * Where the comments and changes go (ADR 0094): where the reader pinned
 * them, or, left to itself, beside the page while that shows marks (ADR
 * 0043) and otherwise beside the LaTeX (ADR 0035). Never beside a closed
 * pane. Pure.
 */
import type { PaneView } from '../util/pane-layout.ts';

/** Beside one of the two texts, or a column at the window's edge. */
export type ReviewPlace = 'editor' | 'page' | 'window';
export type ReviewDock = 'auto' | ReviewPlace;

export const REVIEW_DOCKS: { dock: ReviewDock; label: string }[] = [
  { dock: 'auto', label: 'Place automatically' },
  { dock: 'editor', label: 'Pin beside the LaTeX' },
  { dock: 'page', label: 'Pin beside the page' },
  { dock: 'window', label: 'Pin at the window’s edge' },
];

export interface ReviewPlacing {
  reviewMargin: boolean;
  reviewDock: ReviewDock;
  view: PaneView;
  /** The page shows marks. */
  marks: boolean;
  /** The layout has a column for them at the window's edge. */
  edge: boolean;
  /** Each pane's width, with the comments in it. */
  editorWidth: number;
  pageWidth: number;
}

/** A pane this wide fits them and its text; pinned, they stay in less. */
const ROOMY = 520;
const ENOUGH = 416;

/** Null: hidden, or no room. The Comments view has them then. */
export function reviewPlace(s: ReviewPlacing): ReviewPlace | null {
  if (!s.reviewMargin) return null;
  if (s.reviewDock === 'window' && s.edge) return 'window';
  const pinned = s.reviewDock === 'editor' || s.reviewDock === 'page';
  const width = pinned ? ENOUGH : ROOMY;
  const fits = {
    editor: s.view !== 'preview' && s.editorWidth >= width,
    page: s.view !== 'editor' && s.pageWidth >= width,
  };
  if (!pinned)
    return s.marks && fits.page ? 'page' : fits.editor ? 'editor' : null;
  const first = s.reviewDock === 'page' ? 'page' : 'editor';
  const second = first === 'page' ? 'editor' : 'page';
  return fits[first] ? first : fits[second] ? second : null;
}

/** The remembered `review-dock` preference. */
export const parseReviewDock = (text: string | null): ReviewDock =>
  REVIEW_DOCKS.find(({ dock }) => dock === text)?.dock ?? 'auto';
