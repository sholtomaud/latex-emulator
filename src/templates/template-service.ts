import type { Finding } from '../submission/finding.ts';
import { bySeverity } from '../submission/finding.ts';
import { checkPack } from '../submission/check-pack.ts';
import { findPack } from '../submission/packs/index.ts';
import {
  chooseVenue,
  submissionInput,
} from '../submission/submission-service.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdits } from '../store/editor-bridge.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import type { TextEdit } from '../changes/changes.ts';
import { applyEdits, switchFormat } from './switch.ts';
import type { Format } from './switch.ts';
import { FORMATS } from './templates.ts';
import type { Template } from './templates.ts';

/**
 * Browser wiring for templates (ADR 0048): start a document from one, or
 * switch the open document to another format.
 */

export async function startFrom(template: Template): Promise<void> {
  await workspaceActions.createFrom(
    template.id === 'blank' ? 'Untitled' : template.name,
    template.source
  );
  if (template.pack) chooseVenue(template.pack);
}

export interface SwitchPlan {
  /** The text the edits are for: they mean nothing in any other. */
  source: string;
  format: Format;
  edits: TextEdit[];
  /** What changes, and what the new venue would then say. */
  findings: Finding[];
}

/** What switching the open document would do; null when none is open. */
export async function planSwitch(format: Format): Promise<SwitchPlan | null> {
  const input = await submissionInput();
  if (!input) return null;
  const { source } = input;
  const { edits, notes } = switchFormat(source, format);
  const pack = findPack(FORMATS.find((f) => f.id === format)?.pack ?? '');
  const venue =
    pack && edits.length
      ? checkPack(pack, { ...input, source: applyEdits(source, edits) })
      : [];
  return {
    source,
    format,
    edits,
    findings: bySeverity([
      ...notes,
      // Their places are in the new text, which isn't there yet.
      ...venue
        .filter((f) => f.severity !== 'info')
        .map(({ severity, code, message }) => ({ severity, code, message })),
    ]),
  };
}

/** Make the change, as one undo step; false if the text has moved on. */
export function applySwitch(plan: SwitchPlan): boolean {
  if (documentStore.getState().source !== plan.source) return false;
  if (!requestEdits(plan.edits)) return false;
  chooseVenue(FORMATS.find((f) => f.id === plan.format)?.pack ?? 'arxiv');
  return true;
}
