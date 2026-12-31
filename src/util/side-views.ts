/**
 * The primary side bar's views (ADR 0022), and what clicking an activity
 * bar icon does: open that view, or close the side bar if it is the one
 * showing (as in VS Code). Pure.
 */

export const SIDE_VIEWS = [
  'explorer',
  'versions',
  // The article's plan: its sections and those suggested (ADR 0084).
  'plan',
  'references',
  // Zettels: the notes the document draws on (ADR 0070).
  'zettels',
  'storage',
  // Comment threads on the open document (ADR 0025).
  'comments',
  // Submissions, and what else a career needs (ADR 0062).
  'career',
  // Assistant setup: providers, keys and models (ADR 0023).
  'assistant',
  // Extensions, on and off (ADR 0069).
  'extensions',
] as const;

/** One of the app's, or an extension's: `ext:<its id>/<the view's>`. */
export type SideView = (typeof SIDE_VIEWS)[number] | `ext:${string}`;

export const extensionView = (extension: string, view: string): SideView =>
  `ext:${extension}/${view}`;

const isExtensionView = (value: string | null): value is `ext:${string}` =>
  /^ext:[a-z0-9-]+\/[a-z0-9-]+$/.test(value ?? '');

export function parseSideView(value: string | null): SideView {
  return isExtensionView(value)
    ? value
    : (SIDE_VIEWS.find((v) => v === value) ?? 'explorer');
}

export function activateView(
  state: { explorerOpen: boolean; sideView: SideView },
  view: SideView
): { explorerOpen: boolean; sideView: SideView } {
  const showing = state.explorerOpen && state.sideView === view;
  return { explorerOpen: !showing, sideView: view };
}
