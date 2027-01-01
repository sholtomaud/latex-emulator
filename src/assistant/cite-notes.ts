/** What the chat says about a citation in a suggestion (ADR 0034). Pure. */
import type { CiteCheck } from '../references/cite-check.ts';

export function citeNote({
  key,
  state,
  known,
  candidates,
  message,
}: CiteCheck) {
  const instead = candidates.length ? ' The closest you have:' : '';
  switch (state) {
    case 'library':
      return '';
    case 'checking':
      return `Looking for ${key} in Zotero…`;
    case 'zotero':
      return `${key} is in Zotero. Using this adds it to your references.`;
    case 'missing':
      if (known) return `${key} is in your references already, as ${known}.`;
      return `${key} isn’t in your references or Zotero, so the work may not exist.${instead}`;
    case 'no-zotero':
      return `${key} isn’t in your references. Connect Zotero (References → Zotero plugin) to look there too.${instead}`;
    case 'failed':
      return `${key} isn’t in your references, and Zotero couldn’t be searched: ${message}${instead}`;
    case 'unchecked':
      return `${key} isn’t in your references.${instead}`;
  }
}
