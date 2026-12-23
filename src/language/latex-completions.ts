/**
 * What the editor offers while LaTeX is typed: commands after a backslash,
 * environments in \begin{…} and \end{…}, and labels in \ref{…}. Names,
 * arguments and documentation come from the registry (AGENTS.md §6), and
 * the place in the document from the parser's AST. Citation keys are
 * cite-context.ts's. Pure: no Monaco.
 */
import { parse } from '../latex/parser/parser.ts';
import type { Node, RootNode } from '../latex/ast/nodes.ts';
import {
  CITE_COMMANDS,
  commandNames,
  environmentNames,
  lookupCommand,
  lookupEnvironment,
} from '../latex/commands/registry.ts';
import {
  mathCommandArguments,
  mathCommandNames,
} from '../latex/math/symbols.ts';
import { walkAll } from '../latex/lint/walk.ts';
import type { Range } from '../latex/source.ts';
import { keyContextAt } from './cite-context.ts';

export interface LatexCompletion {
  label: string;
  detail: string;
  /** Snippet text where it has a `$1` (never for labels): the cursor goes there. */
  insert: string;
  /** Ask for a citation key or label once inserted. */
  asksKey: boolean;
}

export interface LatexCompletions {
  kind: 'command' | 'environment' | 'label';
  /** What choosing one replaces. */
  replace: Range;
  items: LatexCompletion[];
}

type Place = 'text' | 'math' | 'literal';

const REF_COMMANDS = new Set(['ref', 'eqref', 'pageref']);
const isRef = (name: string) => REF_COMMANDS.has(name);
const LETTERS = /^[A-Za-z]+$/;

/** Is `offset` in text, maths, or somewhere nothing is a command? */
function placeAt(nodes: Node[], offset: number, place: Place): Place {
  for (const n of nodes) {
    if (n.range.start >= offset) break;
    if (n.kind === 'comment' && offset <= n.range.end) return 'literal';
    if (offset >= n.range.end && !(offset === n.range.end && 'args' in n))
      continue;
    switch (n.kind) {
      case 'verb':
      case 'verbatim':
        return 'literal';
      case 'math':
        return placeAt(n.children, offset, 'math');
      case 'group':
        return placeAt(n.children, offset, place);
      case 'command':
      case 'environment': {
        for (const a of n.args)
          if (a.range.start < offset && offset < a.range.end)
            return placeAt(
              a.children,
              offset,
              n.kind === 'command' && n.name === 'text' ? 'text' : place
            );
        if (n.kind === 'environment')
          return placeAt(n.children, offset, n.mathMode ? 'math' : place);
      }
    }
  }
  return place;
}

const ENVIRONMENT = /\\(begin|end)\s*\{([A-Za-z]+\*?)\}/g;

/** Environments opened in `text` and not closed there, outermost first. */
function openEnvironments(text: string): string[] {
  const open: string[] = [];
  for (const [, which, name] of text.matchAll(ENVIRONMENT))
    if (which === 'begin') open.push(name);
    else if (open.includes(name)) open.length = open.lastIndexOf(name);
  return open;
}

/** The \end{…}s in `text` whose \begin is before it. */
function unmatchedEnds(text: string): number {
  let depth = 0;
  let ends = 0;
  for (const [, which] of text.matchAll(ENVIRONMENT))
    if (which === 'begin') depth++;
    else if (depth) depth--;
    else ends++;
  return ends;
}

const braces = (count: number) =>
  Array.from({ length: count }, (_, i) => `{$${i + 1}}`).join('');

const mandatory = (args: string[] = []) => args.filter((a) => a === 'm').length;

function commands(math: boolean, hasArguments: boolean): LatexCompletion[] {
  const names = new Set(commandNames().filter((n) => LETTERS.test(n)));
  if (math) for (const n of mathCommandNames()) names.add(n);
  return [...names].map((name) => {
    const spec = lookupCommand(name);
    const count = spec ? mandatory(spec.args) : mathCommandArguments(name);
    return {
      label: `\\${name}`,
      detail: spec?.doc ?? 'Maths.',
      insert: `\\${name}${hasArguments ? '' : braces(count)}`,
      asksKey:
        !hasArguments &&
        (CITE_COMMANDS.has(name) || name === 'nocite' || isRef(name)),
    };
  });
}

function labels(root: RootNode, text: string, typed: string) {
  const q = typed.toLowerCase();
  const found = new Map<string, LatexCompletion>();
  walkAll(root, (n) => {
    if (n.kind !== 'command' || n.name !== 'label') return;
    const arg = n.args.find((a) => !a.optional);
    const key = arg && text.slice(arg.range.start + 1, arg.range.end - 1);
    if (!key || found.has(key) || !key.toLowerCase().includes(q)) return;
    const line = text.slice(0, n.range.start).split('\n').length;
    found.set(key, {
      label: key,
      detail: `line ${line}`,
      insert: key,
      asksKey: false,
    });
  });
  // Keys starting with what was typed first, each group in source order.
  const starts = (c: LatexCompletion) => c.label.toLowerCase().startsWith(q);
  const all = [...found.values()];
  return [...all.filter(starts), ...all.filter((c) => !starts(c))];
}

export function latexCompletionsAt(
  text: string,
  offset: number
): LatexCompletions | null {
  const before = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
  const env = /\\(begin|end)\s*\{([A-Za-z]*\*?)$/.exec(before);
  const command = env ? null : /(\\+)([A-Za-z]*)$/.exec(before);
  // An even run of backslashes is line breaks, not a command's start.
  const naming = command && command[1].length % 2 === 1;
  if (!env && !naming && !/\\(?:ref|eqref|pageref)\*?\s*\{[^}]*$/.test(before))
    return null;

  const { root } = parse(text);
  const place = placeAt(root.children, offset, 'text');
  if (place === 'literal') return null;

  if (env) {
    const start = offset - env[2].length;
    let end = offset;
    while (/[A-Za-z*]/.test(text[end] ?? '')) end++;
    const brace = text[end] === '}';
    const open = openEnvironments(text.slice(0, offset - env[0].length));
    if (env[1] === 'end')
      return {
        kind: 'environment',
        replace: { start, end },
        items: [...new Set(open.reverse())].map((name) => ({
          label: name,
          detail: 'Closes the environment.',
          insert: brace ? name : `${name}}`,
          asksKey: false,
        })),
      };
    const closed = unmatchedEnds(text.slice(end)) > open.length;
    return {
      kind: 'environment',
      replace: { start, end: brace && !closed ? end + 1 : end },
      items: environmentNames().map((name) => {
        const spec = lookupEnvironment(name)!;
        return {
          label: name,
          detail: spec.doc,
          insert: closed
            ? brace
              ? name
              : `${name}}`
            : `${name}}${braces(mandatory(spec.args))}\n\t$0\n\\end{${name}}`,
          asksKey: false,
        };
      }),
    };
  }

  if (naming) {
    const start = offset - command[2].length - 1;
    let end = offset;
    while (/[A-Za-z]/.test(text[end] ?? '')) end++;
    return {
      kind: 'command',
      replace: { start, end },
      items: commands(place === 'math', /[{[]/.test(text[end] ?? '')),
    };
  }

  const key = keyContextAt(root, offset, text, isRef);
  return (
    key && {
      kind: 'label',
      replace: key.replace,
      items: labels(root, text, key.prefix),
    }
  );
}
