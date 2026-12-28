import type { CommandNode, Node } from './ast/nodes.ts';
import { keyText } from './ast/to-latex.ts';
import { packageOptions } from './document/structure.ts';

/**
 * Theorem-like environments: those a class defines, and those a document
 * makes with latex.ltx's \newtheorem. Pure.
 */
export interface TheoremDef {
  title: Node[] | string;
  /** The counter it steps, or null when it isn't numbered. */
  counter: string | null;
  /** The counter that resets it and goes before its number. */
  within?: string;
  head: 'bf' | 'it' | 'sc';
  body: 'it' | 'rm';
  /** What ends the heading. */
  end: string;
  /** An optional argument is the heading, not a note after it. */
  noteIsTitle?: true;
  /** A note in type of its own (amsthm's \thm@notefont). */
  noteFont?: 'rm';
  /** Skips smaller than usual: remarks' are half, a proof's is 6pt. */
  skip?: 'plain' | 'remark' | 'proof';
  /** The environment ends with \qed; IEEEtran's box is filled. */
  qed?: true | 'filled';
}

/** amsthm.sty's \theoremstyle's: \th@plain, \th@definition, \th@remark. */
const STYLES: Record<string, Pick<TheoremDef, 'head' | 'body' | 'skip'>> = {
  plain: { head: 'bf', body: 'it' },
  definition: { head: 'bf', body: 'rm' },
  remark: { head: 'it', body: 'rm', skip: 'remark' },
};

/** amsthm.sty's proof. */
const PROOF: TheoremDef = {
  title: 'Proof',
  counter: null,
  head: 'it',
  body: 'rm',
  end: '.',
  noteIsTitle: true,
  skip: 'proof',
  qed: true,
};

const mandatory = (c: CommandNode) => c.args.filter((a) => !a.optional);

/**
 * \newtheorem{name}[counter]{Title}[within]. The heading is
 * \bfseries, the text \itshape, and nothing ends the heading (latex.ltx
 * \@begintheorem). amsthm ends it with a full stop, and adds \theoremstyle,
 * \newtheorem* and proof.
 */
export function newTheorems(
  nodes: Node[],
  defined: Record<string, TheoremDef>,
  look: Pick<TheoremDef, 'head' | 'body' | 'end'> = { ...STYLES.plain, end: '' }
): Record<string, TheoremDef> {
  const out = { ...defined };
  const amsthm = 'proof' in defined ? null : packageOptions(nodes, 'amsthm');
  if (amsthm) out.proof = PROOF;
  let style: (typeof STYLES)[string] = amsthm ? STYLES.plain : look;
  for (const n of nodes) {
    if (n.kind === 'environment' && n.name === 'document') break;
    if (n.kind !== 'command') continue;
    if (n.name === 'theoremstyle')
      style = STYLES[keyText(mandatory(n)[0]?.children ?? [])] ?? STYLES.plain;
    if (n.name !== 'newtheorem') continue;
    const [nameArg, titleArg] = mandatory(n);
    const name = keyText(nameArg?.children ?? []).trim();
    if (!name || !titleArg) continue;
    const optional = (after: boolean) => {
      const arg = n.args.find(
        (a) => a.optional && a.range.start > titleArg.range.start === after
      );
      return arg && keyText(arg.children).trim();
    };
    const shared = optional(false);
    // It counts, and prints, as the one it shares.
    const within = shared ? out[shared]?.within : optional(true);
    out[name] = {
      title: titleArg.children,
      counter: n.star ? null : shared ? (out[shared]?.counter ?? shared) : name,
      ...(within ? { within } : {}),
      ...style,
      ...(amsthm
        ? { skip: style.skip ?? 'plain', end: '.', noteFont: 'rm' }
        : { end: look.end }),
    };
  }
  return out;
}
