import type {
  CommandNode,
  EnvironmentNode,
  Node,
} from '../../latex/ast/nodes.ts';
import { keyText } from '../../latex/ast/to-latex.ts';
import { llncsLayout } from '../../latex/classes/llncs.ts';
import { walk } from '../../render/bibliography.ts';
import {
  addNotes,
  comments,
  emptyFront,
  environment,
  joinLines,
  list,
  mandatory,
  newAuthor,
  notesOf,
  split,
  thanksOf,
  theoremsAt,
  theoremsOf,
  without,
  withoutThanks,
} from './front.ts';
import type { Author, ClassFormat, Doc, Front } from './front.ts';

const ORCID = 'https://orcid.org/';
const THEOREMS = llncsLayout([]).theorems;

/** Springer's Lecture Notes in Computer Science (ADR 0073). Pure. */
export const LLNCS_FORMAT: ClassFormat = {
  class: 'llncs',
  // The class is for 10pt on its own page.
  options: () => ['runningheads'],
  natbib: 'numbers',
  bibliographyStyle: () => 'splncs04',

  read(doc) {
    const front = emptyFront();
    const take = (name: string) => {
      const found = doc.commands(name);
      found.forEach((c) => doc.edit.cut(c.range));
      return found.at(-1);
    };
    const title = take('title');
    if (title) {
      const { kept, thanks } = withoutThanks(doc, mandatory(title));
      front.title = kept;
      front.titleNotes = thanks;
    }
    const subtitle = take('subtitle');
    if (subtitle) front.title += `: ${doc.src(mandatory(subtitle))}`;
    ['titlerunning', 'authorrunning', 'toctitle', 'tocauthor'].forEach(take);

    const institutes = split(mandatoryOf(take('institute')), 'and').map(
      (nodes) => readInstitute(doc, nodes)
    );
    const at = institutes.map((): Author[] => []);
    for (const part of split(mandatoryOf(take('author')), 'and')) {
      const { author, numbers } = readAuthor(doc, part);
      if (!author.name) continue;
      const own = numbers.length || at.length > 1 ? numbers : [1];
      for (const n of own) {
        if (!institutes[n - 1]) continue;
        author.addresses.push(institutes[n - 1].address);
        at[n - 1].push(author);
      }
      author.addresses = author.addresses.filter(Boolean);
      front.authors.push(author);
    }
    // As many addresses as people are one each; else they are the first's.
    institutes.forEach(({ emails, urls }, i) => {
      emails.forEach((e, j) =>
        at[i][emails.length === at[i].length ? j : 0]?.emails.push(e)
      );
      at[i][0]?.urls.push(...urls);
    });

    const abstract = environment(doc.document.children, 'abstract');
    const isKeywords = (c: CommandNode) => c.name === 'keywords';
    if (abstract) {
      front.abstract = without(doc, abstract.children, isKeywords);
      doc.edit.cut(abstract.range);
    }
    const keywords =
      abstract?.children.find(
        (n): n is CommandNode => n.kind === 'command' && isKeywords(n)
      ) ?? take('keywords');
    front.keywords = split(mandatoryOf(keywords), 'and')
      .map(doc.src)
      .filter(Boolean);
    front.at = doc.commands('maketitle')[0]?.range ?? null;
    return front;
  },

  write(front, doc) {
    const out: string[] = [];
    if (front.title !== null)
      out.push(
        `\\title{${front.title}${front.titleNotes.map(thanksOf).join('')}}`
      );
    out.push(...writeAuthors(front), '\\maketitle');
    if (front.abstract !== null || front.keywords.length)
      out.push(
        '\\begin{abstract}',
        ...(front.abstract === null ? [] : [front.abstract]),
        ...(front.keywords.length
          ? [`\\keywords{${front.keywords.join(' \\and ')}}`]
          : []),
        '\\end{abstract}'
      );
    if (front.highlights !== null)
      front.rest.push({ name: 'highlights', text: front.highlights });
    out.push(...comments(front, doc, 'llncs'));
    return { preamble: [], body: out.join('\n') };
  },

  leave(doc) {
    credits(doc);
    defineTheorems(doc);
  },

  /** What the class defines, a document must not define again. */
  join(doc) {
    let styled = false;
    for (const c of doc.commands('newtheorem')) {
      if (Object.hasOwn(THEOREMS, keyText(mandatory(c)).trim()))
        doc.edit.cut(c.range);
      else styled = true;
    }
    for (const c of doc.commands('theoremstyle')) doc.edit.cut(c.range);
    if (styled && doc.commands('theoremstyle').length)
      doc.note(
        'info',
        'theorem-style',
        'llncs sets theorems its own way, so \\theoremstyle was taken out.'
      );
    let authors = false;
    walk(doc.document.children, (n) => {
      if (n.kind === 'command' && /^[Cc]ite(t|alt|author)$/.test(n.name))
        authors = true;
    });
    if (authors)
      doc.note(
        'warning',
        'textual-citations',
        'LNCS numbers its references, and its bibliography style gives no names to \\citet and \\citeauthor. Write those names in the text, with \\cite after them.'
      );
  },
};

const mandatoryOf = (c: CommandNode | undefined) => (c ? mandatory(c) : []);

function readAuthor(doc: Doc, nodes: Node[]) {
  const numbers: number[] = [];
  const thanks: string[] = [];
  const urls: string[] = [];
  const name = without(doc, nodes, (c) => {
    if (c.name === 'inst') numbers.push(...list(mandatory(c)).map(Number));
    else if (c.name === 'thanks') thanks.push(doc.src(mandatory(c)));
    else if (c.name === 'orcidID') urls.push(ORCID + keyText(mandatory(c)));
    else return c.name === 'fnmsep';
    return true;
  });
  const author = { ...newAuthor(name), urls };
  addNotes(author, thanks);
  return { author, numbers };
}

/** "Department, University \\ \email{a@b.org} \\ \url{…}". */
function readInstitute(doc: Doc, nodes: Node[]) {
  const emails: string[] = [];
  const urls: string[] = [];
  const address = split(nodes, '\\')
    .map((line) =>
      without(doc, line, (c) => {
        if (c.name === 'email')
          emails.push(
            ...doc
              .src(mandatory(c))
              // {a,b}@c is two people's; a@b, c@d is as well.
              .split(/,\s*(?![^{]*\})/)
              .filter(Boolean)
          );
        else if (c.name === 'url') urls.push(keyText(mandatory(c)));
        else return false;
        return true;
      }).replace(/^[\s,]+|[\s,]+$/g, '')
    )
    .filter(Boolean)
    .join(', ');
  return { address, emails, urls };
}

function writeAuthors(front: Front): string[] {
  if (!front.authors.length) return [];
  const addresses = [...new Set(front.authors.flatMap((a) => a.addresses))];
  // Somewhere for the e-mails of authors with no address.
  const rows = addresses.length ? addresses : [''];
  const people = front.authors.map((a) => {
    const inst =
      addresses.length > 1 && a.addresses.length
        ? `\\inst{${a.addresses.map((x) => addresses.indexOf(x) + 1).join(',')}}`
        : '';
    const orcid = a.urls
      .filter((u) => u.startsWith(ORCID))
      .map((u) => `\\orcidID{${u.slice(ORCID.length)}}`);
    return a.name + inst + orcid.join('') + notesOf(a).map(thanksOf).join('');
  });
  const institutes = rows.map((x, i) => {
    const here = front.authors.filter(
      (a) => (a.addresses[0] ?? rows[0]) === x || (i === 0 && !a.addresses[0])
    );
    const emails = here.flatMap((a) => a.emails);
    const urls = here.flatMap((a) =>
      a.urls.filter((u) => !u.startsWith(ORCID))
    );
    return joinLines([
      x,
      ...(emails.length ? [`\\email{${emails.join(', ')}}`] : []),
      ...urls.map((u) => `\\url{${u}}`),
    ]).replace(/^\\\\ /, '');
  });
  return [
    `\\author{${people.join(' \\and ')}}`,
    ...(institutes.some(Boolean)
      ? [`\\institute{${institutes.join(' \\and ')}}`]
      : []),
  ];
}

/** The small-type credits, as sections any class has. */
function credits(doc: Doc) {
  const names: Record<string, string> = {
    ackname: 'Acknowledgements',
    discintname: 'Disclosure of interests',
  };
  const { edit } = doc;
  const inside = (env: EnvironmentNode) => {
    const [begin, end] = ['\\begin{credits}', '\\end{credits}'];
    edit.cut({ start: env.range.start, end: env.range.start + begin.length });
    edit.cut({ start: env.range.end - end.length, end: env.range.end });
  };
  walk(doc.document.children, (n) => {
    if (n.kind === 'environment' && n.name === 'credits') inside(n);
    if (n.kind !== 'command' || n.name !== 'subsubsection') return;
    const name = mandatory(n).find((c) => c.kind === 'command');
    if (name?.kind === 'command' && Object.hasOwn(names, name.name))
      edit.replace(n.range, `\\section*{${names[name.name]}}\n`);
  });
}

/** Other classes define no theorems: ask for those the text uses. */
function defineTheorems(doc: Doc) {
  const used = new Set<string>();
  const proofs: CommandNode[] = [];
  walk(doc.document.children, (n) => {
    if (n.kind !== 'environment' || !Object.hasOwn(THEOREMS, n.name)) return;
    used.add(n.name);
    // amsthm ends a proof with the box itself.
    if (n.name === 'proof')
      walk(n.children, (c) => {
        if (c.kind === 'command' && c.name === 'qed') proofs.push(c);
      });
  });
  for (const c of doc.commands('newtheorem'))
    used.delete(keyText(mandatory(c)).trim());
  Object.keys(theoremsOf(doc.to)).forEach((name) => used.delete(name));
  if (!used.size) return;
  proofs.forEach((c) => doc.edit.cut(c.range));
  const lines = ['\\usepackage{amsthm}'];
  for (const [name, def] of Object.entries(THEOREMS)) {
    if (!used.has(name) || name === 'proof') continue;
    const star = def.counter === null ? '*' : '';
    lines.push(`\\newtheorem${star}{${name}}{${String(def.title)}}`);
  }
  doc.edit.insert(theoremsAt(doc), `${lines.join('\n')}\n`);
}
