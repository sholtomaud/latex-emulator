/**
 * The article's plan as commands (ADR 0084): suggesting a section that
 * doesn't exist yet, for the author to approve. Each is a comment, on the
 * heading it goes after or in. Pure.
 */
import { isSuggestedSection } from '../comments/threads.ts';
import type { PlannedSection } from '../comments/threads.ts';
import type { Anchor } from '../comments/anchors.ts';
import { BEGIN, documentHeadings, titleProblem } from '../plan/plan.ts';
import { CommandError, command } from './command.ts';
import type { Caller } from './command.ts';
import { signed } from './comment-commands.ts';
import { openDocument } from './document-commands.ts';
import type { CommandHost } from './host.ts';

/** \subsubsection is the deepest there is. */
const DEEPEST = 3;

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

const about = (s: Pick<PlannedSection, 'title' | 'about'>) =>
  `${s.title}${s.about ? `\n${s.about}` : ''}`;

const checkTitle = (title: string) => {
  const problem = titleProblem(title);
  if (problem) throw new CommandError('refused', `${problem} Nothing changed.`);
};

/** The heading or suggestion a new section goes after or in. */
function placeOf(
  host: CommandHost,
  source: string,
  where: { after?: string; inside?: string }
): { anchor: Anchor; level: number; after?: string } {
  const { after, inside } = where;
  if (after !== undefined && inside !== undefined)
    throw new CommandError(
      'invalid-arguments',
      'Give after or inside, not both.'
    );
  const sections = documentHeadings(source);
  const on = (s: (typeof sections)[number], level: number) => ({
    anchor: {
      ...s.heading,
      quote: source.slice(s.heading.start, s.heading.end),
    },
    level,
  });
  const id = after ?? inside;
  const top = sections.findLast((s) => s.node.level === 1) ?? sections.at(-1);
  if (id === 'start' || (id === undefined && !top)) {
    const start = source.indexOf(BEGIN);
    if (start < 0)
      throw new CommandError(
        'refused',
        `The document has no ${BEGIN} to put a section after.`
      );
    return {
      anchor: { start, end: start + BEGIN.length, quote: BEGIN },
      level: 1,
    };
  }
  if (id === undefined) return on(top!, top!.node.level!);

  const deeper = inside === undefined ? 0 : 1;
  const thread = host.comments.store
    .getState()
    .threads.find((t) => t.id === id);
  if (thread && isSuggestedSection(thread))
    return {
      anchor: thread.anchor,
      level: thread.section.level + deeper,
      after: id,
    };
  // One approved since is a heading like any other.
  const node = sections.find((s) =>
    thread?.section ? s.heading.start === thread.anchor.start : s.node.id === id
  );
  if (!node)
    throw new CommandError(
      'not-found',
      `There is no section ${id}: give a section’s id from get_outline, or the thread_id of one you suggested.`
    );
  const level = node.node.level! + deeper;
  // After the last of those in it: a new one comes at the end.
  const last =
    deeper &&
    sections.findLast(
      (s) =>
        s.node.level === level &&
        node.node.start < s.node.start &&
        s.node.end <= node.node.end
    );
  return on(last || node, level);
}

/** Who suggests a section: an agent's has its own name in the text. */
const planner = ({ name }: Caller) => (name ? 'assistant' : 'plan');

export const PLAN_COMMANDS = [
  command({
    name: 'section_suggest',
    title: 'Suggest a section',
    description:
      'Suggest a new section for the article’s plan. The author sees it in the Plan view, in its place among the sections, and approves or rejects it; approving puts its heading in the document. Say where it goes with after or inside; left out, it goes last. Returns its thread_id, to put others after it or inside it.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'The heading, as LaTeX, without \\section.',
        },
        about: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description:
            'What the section would say, in a sentence or two. It is written from this later.',
        },
        after: {
          type: 'string',
          maxLength: 500,
          description:
            'The section it follows, at the same level: an id from get_outline, a thread_id from section_suggest, or "start" for before the first section.',
        },
        inside: {
          type: 'string',
          maxLength: 500,
          description:
            'The section it is a subsection of (last in it): an id or a thread_id.',
        },
      },
      required: ['title', 'about'],
      additionalProperties: false,
    },
    async run(host, { title, about: what, after, inside }, caller) {
      const { source } = openDocument(host);
      checkTitle(title);
      if (documentHeadings(source).some((s) => same(s.node.title ?? '', title)))
        throw new CommandError(
          'refused',
          `A section “${title}” is already in the document: to change it, comment on its heading.`
        );
      const waiting = host.comments.store
        .getState()
        .threads.filter(isSuggestedSection);
      if (waiting.some((t) => same(t.section.title, title)))
        throw new CommandError(
          'refused',
          `A section “${title}” is already suggested.`
        );
      const { anchor, ...place } = placeOf(host, source, { after, inside });
      if (place.level > DEEPEST)
        throw new CommandError(
          'refused',
          'That is too deep: sections go three levels down.'
        );
      const section = { title: title.trim(), about: what.trim(), ...place };
      const thread = await host.comments.add(
        anchor,
        signed(`New section: ${about(section)}`, caller),
        planner(caller),
        section
      );
      return { thread_id: thread!.id };
    },
  }),
  command({
    name: 'section_revise',
    title: 'Change a suggested section',
    description:
      'Change the title of a section you suggested, or what it would say, while the author hasn’t settled it.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
        thread_id: { type: 'string' },
        title: { type: 'string', minLength: 1, maxLength: 200 },
        about: { type: 'string', minLength: 1, maxLength: 1000 },
      },
      required: ['thread_id'],
      additionalProperties: false,
    },
    async run(host, { thread_id, title, about: what }, caller) {
      openDocument(host);
      const thread = host.comments.store
        .getState()
        .threads.find((t) => t.id === thread_id);
      if (!thread || !isSuggestedSection(thread))
        throw new CommandError(
          'not-found',
          `${thread_id} is not a suggested section waiting for the author.`
        );
      if (title !== undefined) checkTitle(title);
      const section = {
        ...thread.section,
        ...(title ? { title: title.trim() } : {}),
        ...(what ? { about: what.trim() } : {}),
      };
      await host.comments.revise((t) =>
        t.id === thread_id ? { ...t, section } : t
      );
      await host.comments.reply(
        thread_id,
        planner(caller),
        signed(`Changed to: ${about(section)}`, caller)
      );
      return 'Changed.';
    },
  }),
];
