/** What a save by hand (Ctrl/⌘+S, #226) tells the user. Pure. */
export function saveMessage(result: {
  saved: boolean;
  /** Documents are kept in this tab only (RAM-only, or no IndexedDB). */
  memoryOnly: boolean;
}): string {
  if (!result.saved) return 'Not saved.';
  return result.memoryOnly
    ? 'Kept in memory only: closing this tab loses it.'
    : 'Saved.';
}
