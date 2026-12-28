import type { RootNode } from '../ast/nodes.ts';
import type { Diagnostic, Severity } from '../diagnostics.ts';
import type { StyleProfile } from './style.ts';

/** What a rule may read besides the tree (AGENTS §8). */
export interface LintContext {
  /** The whole source the tree was parsed from. */
  source: string;
  /** The document's house style (ADR 0071), if it has one. */
  style?: StyleProfile;
}

export interface LintRuleMeta {
  /** Stable, e.g. `lint/tie-before-ref`. */
  code: string;
  severity: Severity;
  /** One line, for settings and documentation. */
  description: string;
}

/** One file per rule in `rules/`: its meta and a pure check. */
export interface LintRule {
  meta: LintRuleMeta;
  check(root: RootNode, ctx: LintContext): Diagnostic[];
}
