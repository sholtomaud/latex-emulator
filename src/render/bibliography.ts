/**
 * Pass 1 of citation handling (like LaTeX's .aux): find what is cited, run
 * the BibTeX emulator, and read \bibitem labels from the resulting .bbl or
 * from a hand-written thebibliography. Pure: no DOM.
 */
import { parse } from '../latex/parser/parser.ts';
import { bibKeyIndex, parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { runBibtex } from '../latex/bibtex/bibtex.ts';
import { keyText, toLatex } from '../latex/ast/to-latex.ts';
import { packageOptions, plainText } from '../latex/document/structure.ts';
import type { DocumentClass } from '../latex/document/structure.ts';
import { apaOptions } from '../latex/classes/apa7.ts';
import { revtexNotes, revtexOptions } from '../latex/classes/revtex.ts';
import { plainApacite } from '../latex/bibtex/apacite.ts';
import type { CommandNode, EnvironmentNode, Node } from '../latex/ast/nodes.ts';
import type { Diagnostic, DiagnosticFix } from '../latex/diagnostics.ts';
import { withOldKeys } from '../references/old-keys.ts';
import { parseBibitemLabel } from './natbib.ts';
import type { BibLabel } from './natbib.ts';

import { CITE_COMMANDS } from '../latex/commands/registry.ts';
export { CITE_COMMANDS };

/** Keys of a cite command's last mandatory argument, comma-separated. */
export function citeKeys(c: CommandNode): string[] {
  const arg = c.args.filter((a) => !a.optional).at(-1);
  return keyText(arg?.children ?? [])
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

/** Visit every node, including command arguments, in document order. */
export function walk(nodes: Node[], visit: (n: Node) => void) {
  for (const n of nodes) {
    visit(n);
    if (n.kind === 'command') for (const a of n.args) walk(a.children, visit);
    else if (n.kind === 'group' || n.kind === 'environment') {
      if (n.kind === 'environment')
        for (const a of n.args) walk(a.children, visit);
      walk(n.children, visit);
    }
  }
}

/** The name given to \\bibliographystyle, or the class's own. */
export function styleName(scan: CitationScan): string | undefined {
  return scan.style
    ? plainText(scan.style.args.find((a) => !a.optional)?.children ?? []).trim()
    : scan.classStyle;
}

export interface CitationScan {
  /** Cited keys in order of first citation (\nocite included, "*" kept). */
  keys: string[];
  style?: CommandNode;
  bibliography?: CommandNode;
  /** Hand-written thebibliography environments in the body. */
  environments: EnvironmentNode[];
  /** The style the class chooses when the document doesn't. */
  classStyle?: string;
  /** What the class adds to the .bib files (revtexNotes). */
  classBib?: string;
  /** revtex: the \\footnotes set as references, by the key of each. */
  noteKeys?: Map<Node, string>;
}

export function scanCitations(
  body: Node[],
  documentClass?: DocumentClass
): CitationScan {
  const scan: CitationScan = { keys: [], environments: [] };
  const seen = new Set<string>();
  const revtex =
    documentClass?.name === 'revtex4-2'
      ? revtexOptions(documentClass.options)
      : null;
  const footnotes: string[] = [];
  const noteKeys = new Map<Node, string>();
  walk(body, (n) => {
    if (n.kind === 'environment' && n.name === 'thebibliography')
      scan.environments.push(n);
    if (n.kind !== 'command') return;
    if (n.name === 'footnote' && revtex?.footinbib) {
      footnotes.push(toLatex(n.args.find((a) => !a.optional)?.children ?? []));
      const key = `Note${footnotes.length}`;
      noteKeys.set(n, key);
      scan.keys.push(key);
    }
    if (CITE_COMMANDS.has(n.name) || n.name === 'nocite')
      for (const k of citeKeys(n)) {
        if (seen.has(k.toLowerCase())) continue;
        seen.add(k.toLowerCase());
        scan.keys.push(k);
      }
    else if (n.name === 'bibliographystyle') scan.style ??= n;
    else if (n.name === 'bibliography') scan.bibliography ??= n;
  });
  if (
    documentClass?.name === 'apa7' &&
    apaOptions(documentClass.options).natbib
  )
    scan.classStyle = 'apacite';
  if (documentClass?.style?.package === 'acl') scan.classStyle = 'acl_natbib';
  if (revtex && documentClass) {
    scan.classStyle = 'apsrev4-2';
    if (scan.bibliography) {
      const notes = revtexNotes(documentClass.options, footnotes);
      scan.keys.unshift(...notes.keys);
      scan.classBib = notes.bib;
      scan.noteKeys = noteKeys;
    } else {
      const notes = new Set(noteKeys.values());
      scan.keys = scan.keys.filter((k) => !notes.has(k));
    }
  }
  return scan;
}

/** The keys the document cites, \\nocite included ("*" kept), in order. */
export function citedKeys(src: string): string[] {
  const root = parse(src).root;
  const doc = root.children.find(
    (n): n is EnvironmentNode =>
      n.kind === 'environment' && n.name === 'document'
  );
  return scanCitations(doc ? doc.children : root.children).keys;
}

/** The files (without .bib) the document's \\bibliography lists. */
export function bibliographyFiles(src: string): string[] {
  const root = parse(src).root;
  const doc = root.children.find(
    (n): n is EnvironmentNode =>
      n.kind === 'environment' && n.name === 'document'
  );
  return listedFiles(scanCitations(doc ? doc.children : root.children));
}

/** Options of \usepackage[...]{natbib}, or null when natbib isn't loaded. */
export function natbibPackageOptions(nodes: Node[]): string[] | null {
  return packageOptions(nodes, 'natbib');
}

/**
 * Make a .bbl renderable: drop what precedes \begin{thebibliography}, the
 * \providecommand set-up before the first \bibitem, and \penalty0 (a line
 * break opportunity, which the browser finds by itself). ACM's style names
 * each URL before it prints it (\urldef\tempurl); APS's writes a link to
 * nowhere where an entry has none. A link is its text. apacite's commands
 * become what they print.
 */
export function cleanBbl(written: string): string {
  const bbl = plainApacite(written);
  const begin = bbl.search(/\\begin\{thebibliography\}\{[^}]*\}/);
  if (begin === -1) return '';
  const head = /^\\begin\{thebibliography\}\{[^}]*\}/.exec(
    bbl.slice(begin)
  )![0];
  const rest = bbl.slice(begin + head.length);
  const first = rest.search(/\\bibitem\b/);
  const body =
    first === -1
      ? rest.replace(/^[\s\S]*?(?=\\end\{thebibliography\})/, '')
      : rest.slice(first);
  return (head + '\n' + body)
    .replace(/\\penalty0 ?/g, '')
    .replace(
      /\\urldef\\tempurl%\n(\\url\{[^\n]*\})\n([^]*?)\\tempurl/g,
      (_, url: string, before: string) => before + url
    )
    .replace(/\\href@noop\s*\{\}\s*/g, '')
    .replace(/\\(href|Eprint)\s*\{[^{}]*\}\s*(?=\{)/g, '');
}

/** \bibitem labels of a thebibliography environment, by lower-cased key. */
export function bibitemLabels(
  env: EnvironmentNode,
  labels: Map<string, BibLabel>
) {
  let number = 0;
  for (const n of env.children) {
    if (n.kind !== 'command' || n.name !== 'bibitem') continue;
    number++;
    const optional = n.args.find((a) => a.optional);
    const key = keyText(n.args.find((a) => !a.optional)?.children ?? []).trim();
    const label = optional ? toLatex(optional.children) : undefined;
    if (!labels.has(key.toLowerCase()))
      labels.set(key.toLowerCase(), parseBibitemLabel(label, key, number));
  }
}

export interface BibliographyOptions {
  /** The references library: .bib sources by file name (without .bib). */
  bibFiles?: Record<string, string>;
  bstStyles?: Record<string, string>;
  /** Where `\\end{document}` starts (quick fixes insert \\bibliography there). */
  endOfDocument?: number;
}

export interface Bibliography {
  /** The generated thebibliography environment (from the .bbl), if any. */
  environment?: EnvironmentNode;
  labels: Map<string, BibLabel>;
  diagnostics: Diagnostic[];
  /** Why `key` has no bibliography entry, and a fix when there is one. */
  explain(key: string): { message: string; fixes?: DiagnosticFix[] };
}

/** The file names \bibliography lists, without .bib. */
function listedFiles(scan: CitationScan): string[] {
  return scan.bibliography
    ? plainText(scan.bibliography.args.find((a) => !a.optional)?.children ?? [])
        .split(',')
        .map((n) => n.trim().replace(/\.bib$/, ''))
        .filter(Boolean)
    : [];
}

/**
 * Say where an undefined citation's key actually is: in a file the document
 * doesn't list, in a document with no \bibliography, in an entry BibTeX
 * could not read, or nowhere.
 */
export function explainUndefined(
  key: string,
  scan: CitationScan,
  bibFiles: Record<string, string>,
  /** Where `\\end{document}` starts, for inserting a \\bibliography. */
  endOfDocument?: number
): { message: string; fixes?: DiagnosticFix[] } {
  const lower = key.toLowerCase();
  const listed = listedFiles(scan);
  for (const [name, source] of Object.entries(bibFiles)) {
    // Cached per file text: many undefined keys cost one read of each file.
    const index = bibKeyIndex(source);
    const readable = index.readable.has(lower);
    const written = index.written.get(lower);
    if (!readable && written === undefined) continue;
    if (!scan.bibliography)
      return {
        message: `Citation "${key}" is in ${name}.bib, but the document has no \\bibliography. Add \\bibliographystyle{plainnat} and \\bibliography{${name}} where the references should appear.`,
        fixes:
          endOfDocument === undefined
            ? undefined
            : [
                {
                  title: `Add \\bibliography{${name}}`,
                  edits: [
                    {
                      range: { start: endOfDocument, end: endOfDocument },
                      text: `${scan.style ? '' : '\\bibliographystyle{plainnat}\n'}\\bibliography{${name}}\n`,
                    },
                  ],
                },
              ],
      };
    if (!listed.includes(name)) {
      const arg = scan.bibliography.args.find((a) => !a.optional)!;
      return {
        message: `Citation "${key}" is in ${name}.bib, which \\bibliography{${listed.join(',')}} doesn’t list. Use \\bibliography{${[...listed, name].join(',')}}.`,
        fixes: [
          {
            title: `Add ${name} to \\bibliography`,
            edits: [
              {
                range: { start: arg.range.start + 1, end: arg.range.end - 1 },
                text: [...listed, name].join(','),
              },
            ],
          },
        ],
      };
    }
    if (!readable) {
      const { warnings } = parseBibCached(source);
      const line = source.slice(0, written).split('\n').length;
      const problem =
        warnings.find((w) => {
          const at = /\(line (\d+)\)/.exec(w);
          return at && Number(at[1]) >= line;
        }) ?? warnings[0];
      return {
        message: `Citation "${key}" is in ${name}.bib, but BibTeX could not read that entry${problem ? `: ${problem}` : ''}.`,
      };
    }
  }
  return {
    message: `Citation "${key}" is undefined: it is not in any .bib file in the references library.`,
  };
}

const FALLBACK_STYLE = 'plainnat';

export function buildBibliography(
  scan: CitationScan,
  options: BibliographyOptions
): Bibliography {
  const labels = new Map<string, BibLabel>();
  const diagnostics: Diagnostic[] = [];
  const ref = (
    c: CommandNode,
    code: string,
    message: string,
    severity: Diagnostic['severity'] = 'warning'
  ) =>
    diagnostics.push({
      range: c.range,
      code,
      message,
      severity,
      source: 'ref',
    });

  let environment: EnvironmentNode | undefined;
  const command = scan.bibliography;
  if (command) {
    const styles = options.bstStyles ?? {};
    let style = styleName(scan) ?? '';
    if (!styleName(scan))
      ref(
        command,
        'ref/missing-bibliography-style',
        `\\bibliography needs a \\bibliographystyle; ${FALLBACK_STYLE} is used.`
      );
    else if (!styles[style] && (!scan.style || /^icml20\d\d$/.test(style)))
      ref(
        scan.style ?? command,
        'ref/unknown-bibliography-style',
        `The conference’s style file sets the references with ${style}.bst, which the app doesn’t have: the preview shows ${FALLBACK_STYLE}’s.`,
        'info'
      );
    else if (!styles[style])
      ref(
        scan.style ?? command,
        'ref/unknown-bibliography-style',
        `The bibliography style "${style}" is not available; ${FALLBACK_STYLE} is used. Available: ${Object.keys(styles).join(', ') || 'none'}.`
      );
    if (!styles[style]) style = FALLBACK_STYLE;
    const names = plainText(
      command.args.find((a) => !a.optional)?.children ?? []
    )
      .split(',')
      .map((n) => n.trim().replace(/\.bib$/, ''))
      .filter(Boolean);
    const files = options.bibFiles ?? {};
    const sources: string[] = [];
    for (const name of names) {
      if (files[name] !== undefined) sources.push(files[name]);
      else
        ref(
          command,
          'ref/missing-bib-file',
          `${name}.bib is not in the references library: import it, or fix the name.`
        );
    }
    if (scan.classBib) sources.push(scan.classBib);
    const bib = withOldKeys(sources.join('\n'), scan.keys);
    if (styles[style]) {
      const { bbl, warnings } = runBibtex({
        bst: styles[style],
        bib,
        citations: scan.keys,
      });
      for (const w of warnings)
        // apsrev4-2.bst reports a setting of its own that way.
        if (!/didn't find a database entry|--jnrlst /.test(w))
          ref(command, 'ref/bibtex', `BibTeX: ${w}`, 'info');
      const env = parse(cleanBbl(bbl)).root.children.find(
        (n): n is EnvironmentNode =>
          n.kind === 'environment' && n.name === 'thebibliography'
      );
      if (env) {
        environment = env;
        bibitemLabels(env, labels);
      }
    }
  }
  for (const env of scan.environments) bibitemLabels(env, labels);
  return {
    environment,
    labels,
    diagnostics,
    explain: (key) =>
      explainUndefined(
        key,
        scan,
        options.bibFiles ?? {},
        options.endOfDocument
      ),
  };
}
