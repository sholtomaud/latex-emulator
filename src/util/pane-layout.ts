/**
 * Where the panes go (ADR 0022, #217): the editor and the preview, with the
 * side bar and the assistant beside them. What the user chose stays as it
 * is; this works out what fits the window. The editor and a pinned preview
 * keep a width that can be read, and the others float when they would take
 * it. Pure.
 */

import type { ReviewDock } from '../comments/review-place.ts';

/** Both, only the editor (the preview is closed), or only the page. */
export type PaneView = 'both' | 'editor' | 'preview';

export interface PreviewPane {
  view: PaneView;
  /** Pinned: a column nothing covers. Unpinned: it lies over the editor. */
  previewPinned: boolean;
  /** The preview's share of what it and the editor have. */
  previewShare: number;
}

export interface PaneChoices extends PreviewPane {
  explorerOpen: boolean;
  sideBarWidth: number;
  assistantOpen: boolean;
  assistantPinned: boolean;
  assistantWidth: number;
  /** The comments and changes: wanted, and where (ADR 0094). */
  reviewMargin: boolean;
  reviewDock: ReviewDock;
}

export interface PaneLayout {
  /** The grid's columns. */
  columns: string;
  /** In CSS pixels. Closed, the width it would have: it is still laid out. */
  previewWidth: number;
  /** As wide as it was dragged, or what the others leave it. */
  sideBarWidth: number;
  /** From the right edge, for those that float. */
  previewRight: number;
  assistantRight: number;
  /** The comments and changes have a column at the window's edge. */
  reviewAtEdge: boolean;
  /** Which lie over the others. */
  floating: { explorer: boolean; assistant: boolean; preview: boolean };
}

export const EDITOR_MIN = 320;
export const PREVIEW_MIN = 320;
/** The comments and changes: beside a text (13.5rem), and at the edge. */
const REVIEW_BESIDE = 216;
const REVIEW_EDGE = 272;
/** Up to this width the panes are stacked (app-shell.css). */
export const STACKED = 768;
const ACTIVITY_BAR = 48; // 3rem
/** The side bar: as it opens, and the widest it can be dragged (#247). */
export const SIDE_BAR_MIN = 240; // 15rem
export const SIDE_BAR_MAX = 600;
const SIDE_BAR_STEP = 16;

const MIN_SHARE = 0.2;
const MAX_SHARE = 0.8;
const STEP = 0.02;

/** Null when stacked: then there are no columns to work out. */
export function layoutPanes(s: PaneChoices, width: number): PaneLayout | null {
  if (width <= STACKED) return null;
  const beside = s.view === 'both' && s.previewPinned;
  const least =
    s.view === 'preview'
      ? PREVIEW_MIN
      : EDITOR_MIN + (beside ? PREVIEW_MIN : 0);
  // Pinned, the comments keep their place: room is made for them first.
  const window = width - ACTIVITY_BAR;
  const dock = s.reviewMargin ? s.reviewDock : 'auto';
  const reviewAtEdge = dock === 'window' && window - REVIEW_EDGE >= least;
  const edge = reviewAtEdge ? REVIEW_EDGE : 0;
  const besideText =
    (dock === 'editor' || dock === 'page') && window - REVIEW_BESIDE >= least
      ? REVIEW_BESIDE
      : 0;
  const need = least + besideText;
  const editorMin = EDITOR_MIN + (dock === 'editor' ? besideText : 0);
  const previewMin = PREVIEW_MIN + (dock === 'page' ? besideText : 0);
  // It can be narrowed this far to keep its column.
  const sideBar = s.explorerOpen ? SIDE_BAR_MIN : 0;
  const assistant = s.assistantOpen && s.assistantPinned ? s.assistantWidth : 0;
  const room = window - edge;
  // The side bar gives way first; then the assistant; then both.
  const [explorerIn, assistantIn] = (
    [
      [true, true],
      [false, true],
      [true, false],
    ] as const
  ).find(
    ([e, a]) => room - (e ? sideBar : 0) - (a ? assistant : 0) >= need
  ) ?? [false, false];
  const beforeSideBar = room - (assistantIn ? assistant : 0);
  const wantedSideBar = clampSideBar(s.sideBarWidth);
  const dockedSideBar = Math.min(wantedSideBar, beforeSideBar - need);
  const free =
    beforeSideBar - (s.explorerOpen && explorerIn ? dockedSideBar : 0);
  const assistantDocked = assistant > 0 && assistantIn;

  const wanted = Math.round(free * clampShare(s.previewShare));
  const previewWidth =
    s.view === 'preview'
      ? free
      : Math.max(previewMin, Math.min(free - editorMin, wanted));
  const sideBarWidth = explorerIn
    ? dockedSideBar
    : // Floating, it stops at a pinned preview.
      Math.min(wantedSideBar, room - (beside ? previewWidth : 0));
  return {
    columns: [
      '3rem',
      ...(s.explorerOpen && explorerIn ? [`${sideBarWidth}px`] : []),
      'minmax(0, 1fr)',
      ...(beside ? [`${previewWidth}px`] : []),
      ...(assistantDocked ? [`${assistant}px`] : []),
      ...(reviewAtEdge ? [`${REVIEW_EDGE}px`] : []),
    ].join(' '),
    previewWidth,
    sideBarWidth,
    previewRight: (assistantDocked ? assistant : 0) + edge,
    assistantRight: (beside ? previewWidth : 0) + edge,
    reviewAtEdge,
    floating: {
      explorer: s.explorerOpen && !explorerIn,
      assistant: s.assistantOpen && !assistantDocked,
      preview: s.view === 'both' && !s.previewPinned,
    },
  };
}

export function clampShare(share: number): number {
  if (!Number.isFinite(share)) return 0.5;
  return Math.min(MAX_SHARE, Math.max(MIN_SHARE, share));
}

/** The divider's keys: ← widens the preview, Enter halves the space. */
export function shareByKey(key: string, share: number): number | null {
  const next: Record<string, number> = {
    ArrowLeft: share + STEP,
    ArrowRight: share - STEP,
    Home: MAX_SHARE,
    End: MIN_SHARE,
    Enter: 0.5,
  };
  return key in next ? Math.round(clampShare(next[key]) * 1000) / 1000 : null;
}

export function clampSideBar(width: number): number {
  if (!Number.isFinite(width)) return SIDE_BAR_MIN;
  return Math.round(Math.min(SIDE_BAR_MAX, Math.max(SIDE_BAR_MIN, width)));
}

/** The side bar's edge: → widens it, ← narrows it. */
export function sideBarByKey(key: string, width: number): number | null {
  const next: Record<string, number> = {
    ArrowRight: width + SIDE_BAR_STEP,
    ArrowLeft: width - SIDE_BAR_STEP,
    Home: SIDE_BAR_MIN,
    End: SIDE_BAR_MAX,
  };
  return key in next ? clampSideBar(next[key]) : null;
}

/** The remembered `side-bar-width` preference. */
export const parseSideBar = (text: string | null): number =>
  clampSideBar(text ? Number(text) : NaN);

/** The remembered `preview-pane` preference. */
export function parsePreviewPane(text: string | null): PreviewPane {
  let json: unknown = null;
  try {
    json = JSON.parse(text ?? 'null');
  } catch {
    // Use the defaults.
  }
  const o = (typeof json === 'object' && json ? json : {}) as Record<
    string,
    unknown
  >;
  return {
    view: o.view === 'editor' || o.view === 'preview' ? o.view : 'both',
    previewPinned: typeof o.pinned === 'boolean' ? o.pinned : true,
    previewShare: clampShare(typeof o.share === 'number' ? o.share : NaN),
  };
}
