import type { Node } from '../latex/ast/nodes.ts';
import { toLatex } from '../latex/ast/to-latex.ts';
import { parse } from '../latex/parser/parser.ts';
import { walk } from '../render/bibliography.ts';
import { escapeText } from '../convert/escape.ts';
import { frontMatter } from './outline.ts';

/**
 * A cover letter drafted from the paper's own title, authors and abstract
 * (ADR 0047), as a document to finish. What only the author knows is left
 * in [brackets]; nothing is made up. Pure.
 */
export function coverLetter(source: string, venue: string): string {
  const { root } = parse(source);
  const front = frontMatter(source);
  let title = '';
  let journal = '';
  let abstract = '';
  const packages: string[] = [];
  // Their LaTeX, so math and accents survive.
  walk(root.children, (n) => {
    if (n.kind === 'environment' && n.name === 'abstract')
      abstract ||= tidy(n.children);
    if (n.kind !== 'command') return;
    const arg = () =>
      tidy(
        (n.args.find((a) => !a.optional)?.children ?? []).filter(
          (c) => !(c.kind === 'command' && /^(thanks|tnoteref)$/.test(c.name))
        )
      );
    if (n.name === 'usepackage' && MATH.test(arg()))
      packages.push(toLatex([n]));
    if (n.name === 'title') title ||= arg();
    if (n.name === 'abstract') abstract ||= arg();
    if (n.name === 'journal') journal ||= arg();
  });
  const sender = front.authors[0]
    ? escapeText(front.authors[0])
    : '[Your name]';
  return `\\documentclass[11pt,a4paper]{article}
% A cover letter for ${venue}, drafted from the paper. Replace the [brackets].
${packages.map((p) => `${p}\n`).join('')}\\begin{document}

\\noindent \\today

\\noindent Dear [Editor's name],

\\noindent Please consider our manuscript, \`\`${title || '[Title]'}'', for publication in
\\emph{${journal || '[Journal]'}}.

${abstract || '[Say what you did and what you found, in three or four sentences.]'}

[Say what is new here, and why this journal's readers will want it, in two or
three sentences.]

The manuscript is original, has not been published before, and is not under
consideration elsewhere. All the authors have approved it. [Check that each of
these is true, and say so if there is a preprint.]

\\noindent Yours sincerely,

\\noindent ${sender}${front.authors.length > 1 ? ', on behalf of all the authors' : ''}\\\\{}
[Address and e-mail]

\\end{document}
`;
}

/** Packages the abstract's math may need. */
const MATH = /\b(ams\w+|bm|siunitx|mathtools)\b/;

const tidy = (nodes: Node[]) =>
  toLatex(nodes)
    .replace(/[ \t]+/g, ' ')
    .trim();
