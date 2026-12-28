import { ARTICLE_FORMAT } from './article.ts';
import type { ClassFormat } from './front.ts';

/**
 * The Association for Computational Linguistics' acl.sty (ADR 0080):
 * article's title page, with \And between authors. Pure.
 */
export const ACL_FORMAT: ClassFormat = {
  ...ARTICLE_FORMAT,
  style: /^acl$/,
  styleOptions: 'review',
  options: () => ['11pt'],
  // acl.sty loads it, and chooses acl_natbib.bst.
  natbib: 'class',
  bibliographyStyle: () => null,
  write(front, doc) {
    const { preamble, body } = ARTICLE_FORMAT.write(front, doc);
    return {
      preamble: preamble
        .filter((l) => l !== '\\date{}')
        .map((l) =>
          l.startsWith('\\author{') ? l.replaceAll(' \\and ', ' \\And ') : l
        ),
      body,
    };
  },
};
