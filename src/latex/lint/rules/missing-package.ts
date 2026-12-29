import type { CommandNode, Node, RootNode } from '../../ast/nodes.ts';
import type { Diagnostic, TextEdit } from '../../diagnostics.ts';
import { packageOptions, plainText } from '../../document/structure.ts';
import type { LintRule } from '../types.ts';
import { walkAll } from '../walk.ts';

/**
 * A command or environment from a package the preamble doesn't load (#89).
 * The emulator shows it anyway, but pdflatex stops with "Undefined control
 * sequence" (or "Environment … undefined"). Which package defines what:
 *
 * - graphicx.sty, graphics.sty: \includegraphics
 * - booktabs.sty: \toprule, \midrule, \bottomrule, \cmidrule, \addlinespace
 * - listings.sty: lstlisting, \lstinline, \lstset, \lstdefinestyle
 * - amsmath.sty: align, gather, multline, equation* and their starred
 *   forms, aligned, cases, the matrix environments, \eqref, \text, \dfrac,
 *   \tfrac, \binom, \operatorname (amsopn.sty, which amsmath loads)
 * - amsfonts.sty (amssymb.sty loads it): \mathbb, \mathfrak
 * - algpseudocode.sty: algorithmic; algorithm.sty: algorithm
 * - amsthm.sty: \theoremstyle
 * - natbib.sty: \citep, \citet and the rest of its author–year commands;
 *   elsarticle.cls loads it (\RequirePackage{natbib})
 * - hyperref.sty: \href; url.sty or hyperref.sty: \url
 */
const NEEDS: Record<string, readonly string[]> = {
  includegraphics: ['graphicx', 'graphics'],
  toprule: ['booktabs'],
  midrule: ['booktabs'],
  bottomrule: ['booktabs'],
  cmidrule: ['booktabs'],
  addlinespace: ['booktabs'],
  lstlisting: ['listings'],
  lstinline: ['listings'],
  lstset: ['listings'],
  lstdefinestyle: ['listings'],
  align: ['amsmath'],
  'align*': ['amsmath'],
  gather: ['amsmath'],
  'gather*': ['amsmath'],
  multline: ['amsmath'],
  'multline*': ['amsmath'],
  'equation*': ['amsmath'],
  aligned: ['amsmath'],
  cases: ['amsmath'],
  pmatrix: ['amsmath'],
  bmatrix: ['amsmath'],
  Bmatrix: ['amsmath'],
  vmatrix: ['amsmath'],
  Vmatrix: ['amsmath'],
  eqref: ['amsmath'],
  text: ['amsmath'],
  dfrac: ['amsmath'],
  tfrac: ['amsmath'],
  binom: ['amsmath'],
  operatorname: ['amsmath'],
  numberwithin: ['amsmath'],
  mathbb: ['amssymb', 'amsfonts'],
  mathfrak: ['amssymb', 'amsfonts'],
  algorithmic: ['algpseudocode'],
  algorithm: ['algorithm'],
  theoremstyle: ['amsthm'],
  citep: ['natbib'],
  citet: ['natbib'],
  citealt: ['natbib'],
  citealp: ['natbib'],
  citeauthor: ['natbib'],
  citeyear: ['natbib'],
  citeyearpar: ['natbib'],
  Citep: ['natbib'],
  Citet: ['natbib'],
  href: ['hyperref'],
  url: ['url', 'hyperref'],
};

/** Classes that load a package themselves. */
const CLASS_LOADS: Record<string, readonly string[]> = {
  elsarticle: ['natbib'],
};

/** What the class and the preamble load, and where another package goes. */
function preamble(root: RootNode) {
  const top = root.children;
  const cls = top.find(
    (n): n is CommandNode => n.kind === 'command' && n.name === 'documentclass'
  );
  if (!cls) return null;
  const className = plainText(
    cls.args.find((a) => !a.optional)?.children ?? []
  ).trim();
  // After the last \usepackage in the preamble, else after \documentclass.
  let anchor: Node = cls;
  for (const n of top) {
    if (n.kind === 'environment' && n.name === 'document') break;
    if (n.kind === 'command' && n.name === 'usepackage') anchor = n;
  }
  return {
    at: anchor.range.end,
    loaded: (p: string) =>
      packageOptions(top, p) !== null ||
      (CLASS_LOADS[className] ?? []).includes(p),
  };
}

const addPackage = (at: number, pkg: string): TextEdit => ({
  range: { start: at, end: at },
  text: `\n\\usepackage{${pkg}}`,
});

/** The edit that loads a package, or null if it is loaded (or has no class). */
export function packageEdit(root: RootNode, pkg: string): TextEdit | null {
  const found = preamble(root);
  return found && !found.loaded(pkg) ? addPackage(found.at, pkg) : null;
}

export const missingPackage: LintRule = {
  meta: {
    code: 'lint/missing-package',
    severity: 'warning',
    description:
      'A command or environment from a package the preamble doesn’t load.',
  },
  check(root) {
    const found = preamble(root);
    if (!found) return [];
    const { at, loaded } = found;

    const out: Diagnostic[] = [];
    const reported = new Set<string>();
    walkAll(root, (n) => {
      // lstlisting's body is verbatim, so it parses as a verbatim node.
      const name =
        n.kind === 'command' || n.kind === 'environment'
          ? n.name
          : n.kind === 'verbatim'
            ? n.env
            : null;
      if (name === null) return;
      const packages = NEEDS[name];
      if (!packages || packages.some(loaded) || reported.has(packages[0]))
        return;
      const pkg = packages[0];
      reported.add(pkg);
      const what = n.kind === 'command' ? `\\${name}` : name;
      out.push({
        range: n.kind === 'command' ? n.nameRange : n.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `${what} needs the ${pkg} package. Add \\usepackage{${pkg}} to the preamble, or pdflatex stops with “Undefined control sequence”.`,
        source: 'lint',
        fixes: [
          {
            title: `Add \\usepackage{${pkg}}`,
            edits: [addPackage(at, pkg)],
          },
        ],
      });
    });
    return out;
  },
};
