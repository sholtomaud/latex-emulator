/**
 * What apacite's commands print. apacite.bst writes each entry in them, and
 * apacite.sty (6.03) turns them into text; here they are turned into plain
 * LaTeX with natbib's labels, as its option natbibapa gives. English only.
 * Pure.
 */

const MONTHS =
  'January February March April May June July August September October November December Winter Spring Summer Fall'.split(
    ' '
  );

const empty = (text: string) => /^[{}\s]*$/.test(text);

/** The parts that aren't empty, with this between them. */
const joined = (parts: string[], between = ', ') =>
  parts.filter((p) => !empty(p)).join(between);

const inBrackets = (text: string) => (empty(text) ? '' : `(${text})`);

/** \PrintOrdinal: 2 is 2nd, and "second" is as it is. */
function ordinal(text: string): string {
  if (!/^\d+$/.test(text)) return text;
  const n = Number(text);
  const suffix =
    n % 100 > 10 && n % 100 < 14
      ? 'th'
      : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

const letter = (n: string) => String.fromCharCode(96 + Number(n));

const publisher = ([address, name]: string[]) => joined([address, name], ': ');

const WORDS: Record<string, string> = {
  bibmessage: 'Msg',
  bibcomputerprogram: 'Computer program',
  bibcomputerprogrammanual: 'Computer program manual',
  bibcomputerprogramandmanual: 'Computer program and manual',
  bibcomputersoftware: 'Computer software',
  bibcomputersoftwaremanual: 'Computer software manual',
  bibcomputersoftwareandmanual: 'Computer software and manual',
  bibprogramminglanguage: 'Programming language',
  bibnodate: 'n.d.',
  bibnotype: '',
  bibcorporate: '',
  BIP: 'in press',
  BIn: 'In',
  Bby: 'by',
  BED: 'Ed.',
  BEDS: 'Eds.',
  BTRANS: 'Trans.',
  BTRANSS: 'Trans.',
  BTRANSL: 'trans.',
  BCHAIR: 'Chair',
  BCHAIRS: 'Chairs',
  BVOL: 'Vol.',
  BVOLS: 'Vols.',
  BNUM: 'No.',
  BNUMS: 'Nos.',
  BEd: 'ed.',
  BCHAP: 'chap.',
  BCHAPS: 'chap.',
  BPG: 'p.',
  BPGS: 'pp.',
  BTR: 'Tech.\\ Rep.',
  BPhD: 'Doctoral dissertation',
  BUPhD: 'Unpublished doctoral dissertation',
  BMTh: "Master's thesis",
  BUMTh: "Unpublished master's thesis",
  BAnd: '\\&',
  BBA: '\\&',
  BBOQ: '',
  BBCQ: '',
  BPBI: '.~',
  BHBI: '.-',
  BCBT: ',',
  BCBL: ',',
  BDBL: ', \\ldots{} ',
  APAChowpublished: '',
  CurrentBib: '',
  protect: '',
};

/** Commands with arguments: how many, and what they print. */
const COMMANDS: Record<string, [number, (args: string[]) => string]> = {
  APACinsertmetastar: [1, () => ''],
  PrintBackRefs: [1, () => ''],
  AX: [1, () => ''],
  corporateAX: [1, () => ''],
  BOthers: [1, () => 'et al.'],
  BOthersPeriod: [1, () => 'et al.'],
  Bem: [1, ([a]) => `\\emph{${a}}`],
  BCnt: [1, ([n]) => letter(n)],
  BCntIP: [1, ([n]) => `-${letter(n)}`],
  BCntND: [1, ([n]) => `-${letter(n)}`],
  PrintOrdinal: [1, ([a]) => ordinal(a)],
  APACmonth: [1, ([a]) => MONTHS[Number(a) - 1] ?? a],
  APACyear: [1, ([a]) => a],
  APACexlab: [1, ([a]) => a],
  APACciteatitle: [1, ([a]) => `\`\`${a}''`],
  APACcitebtitle: [1, ([a]) => `\\emph{${a}}`],
  APACrefYear: [1, ([y]) => `(${y})`],
  APACrefYearMonthDay: [
    3,
    ([y, m, d]) => `(${joined([y, joined([m, d], '~')])})`,
  ],
  APACrefatitle: [2, ([, a]) => a],
  APACrefbtitle: [2, ([, a]) => `\\emph{${a}}`],
  APACrefaetitle: [2, ([, a]) => `[${a}]`],
  APACrefbetitle: [2, ([, a]) => `[${a}]`],
  APACjournalVolNumPages: [
    4,
    ([journal, volume, issue, pages]) =>
      joined([
        `\\emph{${journal}}`,
        `${empty(volume) ? '' : `\\emph{${volume}}`}${inBrackets(issue)}`,
        pages,
      ]),
  ],
  APACaddressPublisher: [2, publisher],
  APACaddressInstitution: [2, publisher],
  APACaddressPublisherEqAuth: [2, ([a]) => publisher([a, 'Author'])],
  APACaddressInstitutionEqAuth: [2, ([a]) => publisher([a, 'Author'])],
  APACaddressSchool: [2, ([address, school]) => joined([school, address])],
  APACtypeAddressSchool: [
    3,
    ([type, address, school]) => inBrackets(joined([type, school, address])),
  ],
  APACorigED: [1, ([a]) => (empty(a) ? '' : `by ${a}, Ed.`)],
  APACorigEDS: [1, ([a]) => (empty(a) ? '' : `by ${a}, Eds.`)],
  APACbVolEdTR: [2, (parts) => inBrackets(joined(parts, '; '))],
  APACbVolEdTRpgs: [
    3,
    ([volume, report, pages]) =>
      inBrackets(joined([volume, joined([report, pages])], '; ')),
  ],
  APACrefnote: [1, ([a]) => inBrackets(a)],
  APACorigyearnote: [
    2,
    ([year, note]) =>
      inBrackets(
        joined(
          [
            empty(year) || year === 'n.d.'
              ? ''
              : `Original work published ${year}`,
            note,
          ],
          '; '
        )
      ),
  ],
  APACorigjournalnote: [
    6,
    ([year, journal, volume, issue, pages, note]) =>
      `(Reprinted from ${joined(
        [
          joined([
            `\\emph{${journal}}`,
            year,
            `${empty(volume) ? '' : `\\emph{${volume}}`}${empty(issue) ? '' : `[${issue}]`}`,
            pages,
          ]),
          note,
        ],
        '; '
      )})`,
  ],
  APACorigbooknote: [
    9,
    ([year, editors, title, edition, volume, pages, address, name, note]) =>
      `(Reprinted from ${joined(
        [
          joined([
            title,
            edition,
            volume,
            pages,
            editors,
            year,
            publisher([address, name]),
          ]),
          note,
        ],
        '; '
      )})`,
  ],
};

/** The group (its text without the braces) or token at `at`. */
function argument(text: string, at: number): { value: string; end: number } {
  while (/\s/.test(text[at] ?? '')) at++;
  if (text[at] !== '{') return { value: text[at] ?? '', end: at + 1 };
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0)
      return { value: text.slice(at + 1, i), end: i + 1 };
  }
  return { value: text.slice(at + 1), end: text.length };
}

function expand(text: string): string {
  let out = '';
  let at = 0;
  while (at < text.length) {
    const name = /^\\([A-Za-z]+)\s*/.exec(text.slice(at, at + 80));
    if (!name) {
      const length = text[at] === '\\' ? 2 : 1;
      out += text.slice(at, at + length);
      at += length;
      continue;
    }
    const after = at + name[0].length;
    if (name[1] === 'unskip') {
      out = out.trimEnd();
      at = after;
    } else if (name[1] === 'citeauthoryear') {
      const args: string[] = [];
      at = after;
      for (let i = 0; i < 3; i++) {
        const { value, end } = argument(text, at);
        args.push(value);
        at = end;
      }
      out += label(args);
    } else if (Object.hasOwn(WORDS, name[1])) {
      out += WORDS[name[1]];
      at = after;
    } else if (Object.hasOwn(COMMANDS, name[1])) {
      const [count, print] = COMMANDS[name[1]];
      const args: string[] = [];
      at = after;
      for (let i = 0; i < count; i++) {
        const { value, end } = argument(text, at);
        args.push(expand(value).trim());
        at = end;
      }
      out += print(args);
    } else {
      out += name[0];
      at = after;
    }
  }
  return out;
}

/**
 * \citeauthoryear{all}{short}{year}, as natbib's label Short(Year)All. \BBA
 * stays: "&" in brackets and "and" in the text (formatCitation).
 */
function label([all, short, year]: string[]): string {
  const names = (text: string) =>
    text
      .split(/\\BBA\b\s*/)
      .map(expand)
      .join('\\BBA ');
  const [, base, exlab] = /^\{(.*?)\}(?:\{(.*)\})?$/s.exec(
    expand(year).trim()
  ) ?? ['', expand(year), undefined];
  // Years of the same authors are all in full: 1955a, 1955b.
  const suffix = exlab?.replace(/[{}\s]/g, '') ?? '';
  return `{${names(short)}}(${base}${suffix}){${names(all)}}`;
}

const isApacite = (bbl: string) => bbl.includes('\\APACinsertmetastar');

/** A .bbl of apacite.bst's as plain LaTeX; any other as it is. */
export function plainApacite(bbl: string): string {
  if (!isApacite(bbl)) return bbl;
  const joinedLines = bbl
    .replace(/(?<!\\)%\n\s*/g, '')
    .replace(/\\\n\s*/g, '\\ ');
  const environments = joinedLines
    .replace(/\\(begin|end)\{APACrefauthors\}/g, '')
    .replace(/\\begin\{APACrefURL\}\s*\[([^\]]*)\]\s*/g, 'Retrieved $1, from ')
    .replace(/\\begin\{APACrefURL\}\s*/g, 'Retrieved from ')
    .replace(/\\begin\{APACrefURLmsg\}\s*/g, 'Message posted to ')
    .replace(/\\begin\{APACrefDOI\}\s*/g, '')
    .replace(/\s*\\end\{APACref(URL|URLmsg|DOI)\}/g, '');
  return expand(environments);
}
