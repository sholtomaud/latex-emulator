import type { Paper } from './paper.ts';

/** A paper for tests, blank but for what matters to them. */
export const paper = (p: Partial<Paper>): Paper => ({
  title: 'A title',
  authors: [],
  year: '',
  venue: '',
  doi: '',
  url: '',
  openAccess: '',
  abstract: '',
  citations: null,
  retracted: false,
  sources: ['OpenAlex'],
  ...p,
});
