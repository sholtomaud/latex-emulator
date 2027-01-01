/**
 * The submission pass in the browser (ADR 0064): the areas' checks, wired
 * to the open document, its references, the chat's model and the venue
 * chosen for its submission package.
 */
import { citationChecks } from '../../assistant/citation-check-service.ts';
import { retractionPrefix } from '../../assistant/review/citation-verdict.ts';
import { changes } from '../../changes/changes-service.ts';
import { comments } from '../../comments/comments-service.ts';
import type { Range } from '../../latex/source.ts';
import { parse } from '../../latex/parser/parser.ts';
import { documentSections } from '../../latex/sections.ts';
import { citeKeyRanges } from '../../references/cite-check.ts';
import { ImageUrls } from '../../render/image-urls.ts';
import { bibStore } from '../../store/bib-store.ts';
import { documentStore } from '../../store/document-store.ts';
import { withHostFigures } from '../../store/host-figures.ts';
import { imageStore } from '../../store/image-store.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import { originality } from '../originality/originality-service.ts';
import { askModel, modelChecks, modelProblem } from '../quality-service.ts';
import { checkDois, duplicates, withDoi } from './bib-check.ts';
import type { BibFinding } from './bib-check.ts';
import { floatFindings } from './floats.ts';
import { findTooWide } from './layout.ts';
import {
  AREAS,
  PLAN_SYSTEM,
  parsePlan,
  planMessage,
  sectionNames,
  sectionsFor,
} from './plan.ts';
import type { AreaId } from './plan.ts';
import { SubmissionPass } from './submission-pass.ts';
import type { AreaResult, PassItem } from './submission-pass.ts';

const source = () => documentStore.getState().source;
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const place = (range: Range) => ({
  range,
  quote: source().slice(range.start, range.end),
});

/** One key for each work, as suggested changes; returns how many. */
function mergeDuplicates(): number {
  let merged = 0;
  // One at a time: each edit moves the others.
  for (;;) {
    const before = source();
    const [d] = duplicates(before, bibStore.getState().sources);
    if (!d) return merged;
    for (const edit of d.edits.toReversed())
      if (
        !changes.suggest({
          ...edit,
          note: `References: ${d.drop} and ${d.keep} are the same work.`,
          author: 'assistant',
          role: 'review',
        })
      )
        return merged;
    if (source() === before) return merged;
    merged++;
  }
}

function doiItem({ message, range, fix }: BibFinding): PassItem {
  return {
    text: message,
    ...place(range),
    ...(fix
      ? {
          action: {
            label: `Use ${fix.to}`,
            run: async () => {
              const next = withDoi(bibStore.getState().sources, fix);
              if (!next) return false;
              await workspaceActions.importBib(
                new File([next.text], `${next.file}.bib`)
              );
              return true;
            },
          },
        }
      : {}),
  };
}

async function references(signal: AbortSignal): Promise<AreaResult> {
  if (!citeKeyRanges(source()).length)
    return { summary: 'The document cites nothing yet.' };
  const merged = mergeDuplicates();
  const now = source();
  const { works, findings, unchecked } = await checkDois(
    now,
    bibStore.getState().sources,
    { fetch: (url, init) => fetch(url, init), signal }
  );
  if (!signal.aborted) await citationChecks.run({ retractionsOnly: true });
  const retracted = new Set(
    citeKeyRanges(source())
      .map(({ key }) => retractionPrefix(key))
      .filter((prefix) =>
        comments.store
          .getState()
          .threads.some(
            (t) => t.status === 'open' && t.messages[0].text.startsWith(prefix)
          )
      )
  ).size;
  return {
    summary: `${plural(works, 'cited work')} checked: ${[
      `${plural(findings.length, 'wrong DOI')}`,
      `${plural(merged, 'duplicate')}`,
      `${retracted} retracted or in doubt`,
    ].join(
      ', '
    )}.${unchecked ? ` ${plural(unchecked, 'DOI')} couldn’t be checked: doi.org didn’t answer.` : ''}`,
    items: findings.map(doiItem),
  };
}

async function formatting(): Promise<AreaResult> {
  // Loaded when needed: the packages' code is the Download dialog's.
  const { chosenVenue, submissionReport } =
    await import('../../submission/submission-service.ts');
  const text = source();
  const urls = new ImageUrls();
  try {
    const wide = await findTooWide({
      source: text,
      bibFiles: bibStore.getState().sources,
      images: withHostFigures(urls.update(imageStore.getState())),
    });
    const report = await submissionReport(chosenVenue());
    const venue = report?.pack?.name ?? 'arXiv';
    const asked = (report?.findings ?? []).filter((f) => f.severity !== 'info');
    const floats = floatFindings(text);
    const items: PassItem[] = [
      ...wide.map((w) => ({
        text: `${w.what} is ${w.excess.toFixed(0) === '0' ? 'less than 1' : w.excess.toFixed(0)} pt wider than the page’s text.`,
        ...place(w.range),
      })),
      ...floats.map((f) => ({ text: f.message, ...place(f.range) })),
      ...asked.map((f): PassItem => ({
        text: `${venue}: ${f.message}`,
        ...(f.range ? place(f.range) : {}),
        ...(f.fix
          ? {
              action: {
                label: f.fix.title,
                run: () =>
                  // The text may have changed since.
                  source() === text &&
                  changes.suggest({
                    ...f.fix!.edit,
                    note: `Formatting: ${venue} asks for this.`,
                    author: 'assistant',
                    role: 'review',
                  }),
              },
            }
          : {}),
      })),
    ];
    return {
      summary: `${plural(wide.length, 'thing')} too wide, ${floats.length} ${floats.length === 1 ? 'problem' : 'problems'} with figures and tables, ${asked.length} with what ${venue} requires.`,
      items,
    };
  } finally {
    urls.clear();
  }
}

export const submissionPass = new SubmissionPass({
  documentId: () => comments.store.getState().documentId ?? '',
  sections: () =>
    sectionNames(source(), documentSections(parse(source()).root, source())),
  problem: modelProblem,
  plan: async (instruction, names, signal) =>
    parsePlan(
      (
        await askModel(
          PLAN_SYSTEM,
          [{ role: 'user', content: planMessage(instruction, names) }],
          signal
        )
      ).content,
      names.length
    ),
  check: async (area: AreaId, plan, signal) => {
    const { checks } = AREAS[area];
    if (checks.length) {
      const problem = modelProblem();
      if (problem) return { summary: problem, skipped: true };
      const stop = () => modelChecks.stop();
      signal.addEventListener('abort', stop);
      try {
        return {
          summary: await modelChecks.run({
            only: new Set<string>(checks),
            sections: sectionsFor(area, plan),
          }),
        };
      } finally {
        signal.removeEventListener('abort', stop);
      }
    }
    if (area === 'originality') {
      const stop = () => originality.stop();
      signal.addEventListener('abort', stop);
      try {
        return { summary: await originality.run() };
      } finally {
        signal.removeEventListener('abort', stop);
      }
    }
    return area === 'references' ? references(signal) : formatting();
  },
});

const follow = () => {
  const { documentId } = comments.store.getState();
  if (documentId) submissionPass.documentChanged(documentId);
};
follow();
comments.store.addEventListener('change', follow);
