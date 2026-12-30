/** What a save by hand (Ctrl/⌘+S, #226) tells the user. Pure. */

/** How saving to the document's folder went. */
export interface FolderResult {
  name: string;
  saved: boolean;
  /** Why not, in the folder's own words. */
  status: string;
}

export interface SaveMessage {
  text: string;
  /** All is well: it needn't stay long. */
  brief: boolean;
}

export function saveMessage(result: {
  /** The browser has the text. */
  saved: boolean;
  /** Documents are kept in this tab only (RAM-only, or no IndexedDB). */
  memoryOnly: boolean;
  /** Null when the document has no folder on this computer. */
  folder: FolderResult | null;
}): SaveMessage {
  const { saved, memoryOnly, folder } = result;
  const stored = saved && !memoryOnly;
  if (!folder) {
    if (stored) return { text: 'Saved.', brief: true };
    const text = saved
      ? 'Kept in memory only: closing this tab loses it.'
      : 'Not saved.';
    return { text, brief: false };
  }
  const to = `${folder.name}/`;
  if (folder.saved) {
    if (stored) return { text: `Saved, also to ${to}.`, brief: true };
    if (saved) return { text: `Saved to ${to}.`, brief: true };
    return { text: `Saved to ${to}, but not in this browser.`, brief: false };
  }
  let what = 'Not saved.';
  if (stored) what = `Saved in this browser, but not to ${to}.`;
  else if (saved) what = `Not saved to ${to}.`;
  return {
    text: `${what} ${folder.status} See the Storage view.`,
    brief: false,
  };
}
