import type { LintRule } from '../types.ts';
import { headingTitle } from '../../sections.ts';
import { walkAll } from '../walk.ts';

const HEADINGS = new Set(['chapter', 'section', 'subsection']);

/** A part that isn't written as a heading. */
const WRITTEN: Record<string, string> = {
  abstract: 'abstract',
  thebibliography: 'references',
  bibliography: 'references',
  tableofcontents: 'contents',
};

const normal = (s: string) =>
  s
    .toLowerCase()
    .replace(/^[\d.\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** “Conclusion” is there as “Conclusions and future work”. */
const isThere = (titles: string[], wanted: string) =>
  titles.some((t) => {
    const at = t.indexOf(wanted);
    return at === 0 || (at > 0 && /[^\p{L}]/u.test(t[at - 1]));
  });

/** The headings the house style asks for (#62). */
export const requiredSection: LintRule = {
  meta: {
    code: 'lint/required-section',
    severity: 'warning',
    description: 'Have the sections the style profile requires.',
  },
  check(root, { source, style }) {
    if (!style?.sections.length) return [];
    const titles: string[] = [];
    walkAll(root, (n) => {
      if (n.kind !== 'command' && n.kind !== 'environment') return;
      if (n.kind === 'command' && HEADINGS.has(n.name))
        titles.push(normal(headingTitle(n)));
      else if (Object.hasOwn(WRITTEN, n.name)) titles.push(WRITTEN[n.name]);
    });
    if (titles.includes('references')) titles.push('bibliography');
    const begin = '\\begin{document}';
    const at = Math.max(0, source.indexOf(begin));
    const end = Math.min(source.length, at + begin.length);
    return style.sections
      .filter(
        (s) =>
          !s
            .split('/')
            .map(normal)
            .filter(Boolean)
            .some((wanted) => isThere(titles, wanted))
      )
      .map((s) => ({
        range: { start: at, end },
        severity: this.meta.severity,
        code: this.meta.code,
        message: `${style.name || 'Your style'} asks for a section called “${s.split('/').join('” or “')}”.`,
        source: 'lint' as const,
      }));
  },
};
