import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceText } from '../changes/changes.ts';
import { unzip } from '../util/zip.ts';
import type { ZipFile } from '../util/zip.ts';
import { buildDocx, exportedText } from './docx.ts';
import type { DocxInput } from './docx.ts';
import { readWord } from './reader.ts';
import { importWord, importMessage } from './word-import.ts';
import type { WordImport } from './word-import.ts';

const wrap = (body: string) =>
  `\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n${body}\n\\end{document}\n`;
const input = (source: string): DocxInput => ({
  name: 'Paper',
  source,
  bibFiles: {},
  images: [],
  bstStyles: {},
  lstLanguages: {},
  now: new Date(Date.UTC(2026, 11, 26)),
  exportId: 'export-1',
});

const WHO = 'w:id="9" w:author="Jane Smith" w:date="2026-12-27T10:00:00Z"';
/** Tracked changes, as Word writes them, for use in the edits below. */
const ins = (t: string, props = '') =>
  `</w:t></w:r><w:ins ${WHO}><w:r>${props}<w:t xml:space="preserve">${t}</w:t></w:r></w:ins><w:r><w:t xml:space="preserve">`;
const del = (t: string) =>
  `</w:t></w:r><w:del ${WHO}><w:r><w:delText xml:space="preserve">${t}</w:delText></w:r></w:del><w:r><w:t xml:space="preserve">`;
const para = (t: string, style = 'BodyText') =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:rPr><w:ins ${WHO}/></w:rPr></w:pPr><w:ins ${WHO}><w:r><w:t>${t}</w:t></w:r></w:ins></w:p>`;

type Change = (xml: string) => string;
const swap =
  (from: string | RegExp, to: string): Change =>
  (xml) => {
    const out = xml.replace(from, () => to);
    assert.ok(out !== xml, `“${from}” is not in the file`);
    return out;
  };

/** Export `source`, change the Word file, and read it back. */
async function returned(
  source: string,
  edits: Change[],
  { current = source, parts = {} as Record<string, string> } = {}
): Promise<{ result: WordImport; text: string }> {
  const encoder = new TextEncoder();
  const files = (await unzip((await buildDocx(input(source))).bytes)).map(
    (f): ZipFile =>
      f.path === 'word/document.xml'
        ? {
            path: f.path,
            bytes: encoder.encode(
              edits.reduce((x, e) => e(x), new TextDecoder().decode(f.bytes))
            ),
          }
        : f
  );
  for (const [path, xml] of Object.entries(parts)) {
    const i = files.findIndex((f) => f.path === path);
    const file = { path, bytes: encoder.encode(xml) };
    if (i < 0) files.push(file);
    else files[i] = file;
  }
  const word = readWord(files);
  assert.equal(word.exportId, 'export-1');
  const result = importWord(
    { source, ...exportedText(input(source)) },
    word,
    current
  );
  assert.ok(result, 'not recognised as a copy');
  return {
    result,
    text: replaceText(
      current,
      result.changes.flatMap((c) => c.edits)
    ),
  };
}

/** The body after the edits, when all of them could be made. */
async function body(source: string, ...edits: Change[]): Promise<string> {
  const { result, text } = await returned(wrap(source), edits);
  assert.deepEqual(result.byHand, []);
  const head = wrap('@').indexOf('@');
  return text.slice(head, text.length - (wrap('').length - head));
}

const RICH = `\\section{Intro}\\label{s:i}
We \\emph{took ten} samples --- see Section~\\ref{s:i} and \\citet{k}.\\footnote{A note $x$ here.} Then $a+b$ is \\textbf{bold}.
% a comment
\\begin{itemize}
  \\item One item
  \\item Two items
\\end{itemize}
\\begin{equation}E=mc^2\\label{e}\\end{equation}
\\begin{table}\\caption{Cap text}\\begin{tabular}{ll}a & b\\\\ c & d\\end{tabular}\\end{table}
\\begin{verbatim}
code here
\\end{verbatim}
\\begin{quote}Quoted.\\end{quote}
\\begin{thebibliography}{1}\\bibitem[Kay(2001)]{k} Kay. Title.\\end{thebibliography}`;

test('an untouched file changes nothing', async () => {
  const { result } = await returned(wrap(RICH), []);
  assert.deepEqual(result, {
    changes: [],
    threads: [],
    byHand: [],
    there: 0,
    formatting: 0,
    equationsLost: false,
  });
});

test('equations a program dropped are not taken for deleted', async () => {
  const source = wrap('With $x$ and $y$.\n\nOne two.');
  const { result, text } = await returned(source, [
    (x) => x.replace(/<m:oMath>.*?<\/m:oMath>/gs, ''),
    swap('two', 'three'),
  ]);
  assert.equal(text, source.replace('two', 'three'));
  assert.ok(result.equationsLost);
});

describe('prose', () => {
  test('words changed, with whose change it is', async () => {
    const source = wrap('We took ten samples of 5\\% salt.\n\nEnd.');
    const { result, text } = await returned(source, [
      swap('ten', `${del('ten')}${ins('12 &amp; more')}`),
    ]);
    assert.equal(text, source.replace('ten', '12 \\& more'));
    assert.equal(result.changes.length, 1);
    assert.equal(result.changes[0].name, 'Jane Smith');
    assert.equal(result.changes[0].at, Date.UTC(2026, 11, 27, 10));
  });

  test('a deletion is its author’s too', async () => {
    const { result, text } = await returned(wrap('We took ten samples.'), [
      swap(' ten', del(' ten')),
    ]);
    assert.equal(text, wrap('We took samples.'));
    assert.equal(result.changes[0].name, 'Jane Smith');
  });

  test('changes made with tracking off are found', async () =>
    assert.equal(
      await body('One two three.', swap('two', 'four')),
      'One four three.'
    ));

  test('inside \\emph stays inside; across it, only the words go', async () => {
    assert.equal(
      await body('We \\emph{took ten} of them.', swap('ten', 'nine')),
      'We \\emph{took nine} of them.'
    );
    assert.equal(
      await body(
        'We \\emph{took ten} of them.',
        swap('ten', ''),
        swap(' of ', ' ')
      ),
      'We \\emph{took }them.'
    );
    assert.equal(
      await body(
        'We \\emph{really} did.',
        swap('really', ''),
        swap(' did', 'did')
      ),
      'We did.'
    );
  });

  test('bold and italic text put in', async () =>
    assert.equal(
      await body(
        'One two.',
        swap(
          'two',
          `two${ins(' very', '<w:rPr><w:i/></w:rPr>')}${ins(' much', '<w:rPr><w:b/></w:rPr>')}`
        )
      ),
      'One two \\emph{very} \\textbf{much}.'
    ));

  test('Greek and signs are written as maths', async () =>
    assert.equal(
      await body('One two.', swap('two', 'α ≤ 2')),
      'One $\\alpha$ $\\leq$ 2.'
    ));

  test('a sentence deleted with its citation and formula', async () =>
    assert.equal(
      await body(
        'First. See \\citet{k} and $x$. Last.\n\n\\begin{thebibliography}{1}\\bibitem[Kay(2001)]{k} Kay.\\end{thebibliography}',
        swap(/ See Kay.*?\. Last/s, ' Last')
      ),
      'First. Last.\n\n\\begin{thebibliography}{1}\\bibitem[Kay(2001)]{k} Kay.\\end{thebibliography}'
    ));

  test('a footnote’s text, and a new one', async () => {
    const source = wrap('One.\\footnote{Old note.} Two.');
    const docx = await unzip((await buildDocx(input(source))).bytes);
    const notes = new TextDecoder().decode(
      docx.find((f) => f.path === 'word/footnotes.xml')!.bytes
    );
    const { text, result } = await returned(
      source,
      [
        swap(
          'Two',
          'Two</w:t></w:r><w:r><w:footnoteReference w:id="77"/></w:r><w:r><w:t>'
        ),
      ],
      {
        parts: {
          'word/footnotes.xml': notes
            .replace('Old', 'New')
            .replace(
              '</w:footnotes>',
              '<w:footnote w:id="77"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> Added 5%.</w:t></w:r></w:p></w:footnote></w:footnotes>'
            ),
        },
      }
    );
    assert.deepEqual(result.byHand, []);
    assert.equal(
      text,
      wrap('One.\\footnote{New note.} Two\\footnote{Added 5\\%.}.')
    );
  });
});

describe('paragraphs', () => {
  const P = /<w:p>(?:(?!<\/w:p>).)*TARGET.*?<\/w:p>/s;
  const paraWith = (t: string) =>
    new RegExp(P.source.replace('TARGET', t), 's');
  const after =
    (t: string, added: string): Change =>
    (xml) => {
      const m = paraWith(t).exec(xml)!;
      const end = m.index + m[0].length;
      return xml.slice(0, end) + added + xml.slice(end);
    };

  test('a new one after another', async () =>
    assert.equal(
      await body('One here.\n\nTwo here.', after('One here', para('New one.'))),
      'One here.\n\nNew one.\n\nTwo here.'
    ));

  test('a new one after a heading, at the end, and a new heading', async () => {
    assert.equal(
      await body('\\section{A b}\\label{x}\nOne.', after('A b', para('New.'))),
      '\\section{A b}\\label{x}\n\nNew.\nOne.'
    );
    assert.equal(
      await body('One.', after('One', para('Next', 'Heading2') + para('New.'))),
      'One.\n\n\\subsection{Next}\n\nNew.'
    );
  });

  test('a new item; and text after a list or a table', async () => {
    const list =
      '\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}\n\nAfter it.';
    assert.equal(
      await body(list, after('Two', para('Three', 'ListParagraph'))),
      list.replace('Two', 'Two\n\\item Three')
    );
    assert.equal(
      await body(list, after('Two', para('Not a third.'))),
      list.replace('After', 'Not a third.\n\nAfter')
    );
    const table = '\\begin{tabular}{l}a\\end{tabular}\n\nAfter it.';
    assert.equal(
      await body(table, (x) =>
        x.replace('</w:tbl>', `</w:tbl>${para('New.')}`)
      ),
      table.replace('After', 'New.\n\nAfter')
    );
  });

  test('deleted: with its \\item or its \\section', async () => {
    const gone = (t: string): Change => swap(paraWith(t), '');
    assert.equal(
      await body('One x.\n\nTwo x.\n\nThree x.', gone('Two')),
      'One x.\n\n\n\nThree x.'
    );
    assert.equal(
      await body(
        '\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}',
        gone('One')
      ),
      '\\begin{itemize}\n\n\\item Two\n\\end{itemize}'
    );
    assert.equal(
      await body('\\section{Title}\\label{a}\nText.', gone('Title')),
      '\nText.'
    );
  });

  test('split and joined', async () => {
    assert.equal(
      await body(
        'One two \\emph{three} four.',
        swap('two ', 'two</w:t></w:r></w:p><w:p><w:r><w:t>')
      ),
      'One two\n\n\\emph{three} four.'
    );
    assert.equal(
      await body(
        'One two.\n\nThree four.',
        swap('two.', 'two. '),
        swap('</w:pPr>', `<w:rPr><w:del ${WHO}/></w:rPr></w:pPr>`)
      ),
      'One two. Three four.'
    );
  });

  test('moved with its commands', async () => {
    const [a, b] = [
      'The first \\emph{long} paragraph has a formula $x^2$ and words.',
      'A second one follows it with other things to say.',
    ];
    const text = await body(`${a}\n\n${b}`, (xml) => {
      const m = paraWith('The first').exec(xml)![0];
      const n = paraWith('A second').exec(xml)![0];
      return xml.replace(m, '').replace(n, n + m);
    });
    assert.equal(text.trim(), `${b}\n\n${a}`);
  });
});

describe('what stays for the author', () => {
  const one = async (edit: Change) => {
    const { result, text } = await returned(wrap(RICH), [edit]);
    assert.equal(text, wrap(RICH), 'nothing was changed');
    assert.equal(result.byHand.length, 1);
    const [note] = result.byHand;
    return {
      at: wrap(RICH).slice(note.anchor.start, note.anchor.end),
      text: note.messages[0].text,
    };
  };

  test('a citation’s text', async () => {
    const note = await one(swap('Kay (2001)', 'Kay (2002)'));
    assert.equal(note.at, '\\citet{k}');
    assert.match(note.text, /change “2001” to “2002”.*command/);
  });

  test('an equation', async () => {
    const note = await one(
      swap(/<m:t([^>]*)>E</, '<m:t$1>F<'.replace('$1', ''))
    );
    assert.match(note.text, /equation/);
    assert.equal(note.at, 'E=mc^2\\label{e}');
  });

  test('a new formula, and a table’s shape', async () => {
    const formula = await one(
      swap(
        'Quoted.',
        'Quoted </w:t></w:r><m:oMath><m:r><m:t>q=1</m:t></m:r></m:oMath><w:r><w:t>.'
      )
    );
    assert.match(formula.text, /add “ ?q=1”/);
    const shape = await one(
      swap(
        '</w:tbl>',
        '<w:tr><w:tc><w:p><w:r><w:t>new</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
      )
    );
    assert.match(shape.text, /shape of a table/);
  });

  test('a number LaTeX makes', async () => {
    const note = await one(swap('Table\u00a01', 'Table\u00a02'));
    assert.match(note.text, /change “1” to “2”/);
  });
});

test('the author’s later edits are kept; the same edit isn’t made twice', async () => {
  const source = wrap('One two three four five six.\n\nSeven eight nine.');
  const edits = [
    swap('two', 'TWO'),
    swap('five', 'FIVE'),
    swap('nine', 'NINE'),
  ];
  const current = source
    .replace('two', 'TWO')
    .replace('five', 'fifth')
    .replace('Seven', 'Then seven');
  const { result, text } = await returned(source, edits, { current });
  assert.equal(text, current.replace('nine', 'NINE'));
  assert.equal(result.there, 1);
  assert.equal(result.byHand.length, 1);
  assert.match(result.byHand[0].messages[0].text, /“five” to “FIVE”.*since/);
  const { start, end } = result.byHand[0].anchor;
  assert.equal(current.slice(start, end), 'fifth');
});

test('comments, replies and resolved ones, on the words they are on', async () => {
  const source = wrap('One two three.\n\nFour \\emph{five} six.');
  const mark = (id: number, t: string) =>
    swap(
      t,
      `</w:t></w:r><w:commentRangeStart w:id="${id}"/><w:r><w:t>${t}</w:t></w:r><w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r><w:r><w:t xml:space="preserve">`
    );
  const comment = (id: number, author: string, text: string, p: string) =>
    `<w:comment w:id="${id}" w:author="${author}" w:date="2026-12-27T10:00:00Z"><w:p w14:paraId="${p}"><w:r><w:t>${text}</w:t></w:r></w:p></w:comment>`;
  const { result } = await returned(source, [mark(1, 'five'), mark(3, 'two')], {
    parts: {
      'word/comments.xml': `<w:comments>${comment(1, 'Jane', 'Why &lt;five&gt;?', 'A')}${comment(2, 'Raj', 'Agreed.', 'B')}${comment(3, 'Raj', 'Done?', 'C')}</w:comments>`,
      'word/commentsExtended.xml':
        '<w15:commentsEx><w15:commentEx w15:paraId="A" w15:done="0"/><w15:commentEx w15:paraId="B" w15:paraIdParent="A"/><w15:commentEx w15:paraId="C" w15:done="1"/></w15:commentsEx>',
    },
  });
  assert.deepEqual(result.changes, []);
  const at = Date.UTC(2026, 11, 27, 10);
  assert.deepEqual(
    result.threads.map((t) => ({
      ...t,
      anchor: source.slice(t.anchor.start, t.anchor.end),
    })),
    [
      {
        anchor: 'two',
        resolved: true,
        messages: [{ name: 'Raj', at, text: 'Done?' }],
      },
      {
        anchor: 'five',
        resolved: false,
        messages: [
          { name: 'Jane', at, text: 'Why <five>?' },
          { name: 'Raj', at, text: 'Agreed.' },
        ],
      },
    ]
  );
});

test('another document is not taken for a copy', () => {
  const source = wrap('One two three four five.');
  const other = {
    exportId: null,
    body: [
      {
        style: '',
        spans: [{ kind: 'text' as const, text: 'Shopping: eggs and milk.' }],
      },
    ],
    notes: [],
    comments: [],
    formatting: 0,
  };
  assert.equal(
    importWord({ source, ...exportedText(input(source)) }, other, source),
    null
  );
});

test('what came of it, in words', () => {
  const none = {
    changes: [],
    threads: [],
    formatting: 0,
    equationsLost: false,
  } as unknown as Parameters<typeof importMessage>[1];
  const nothing = { threads: 0, byHand: 0 };
  assert.equal(
    importMessage('Paper', none, nothing, true),
    'Nothing new in the Word file for “Paper”.'
  );
  const some = {
    ...none,
    changes: [{}, {}],
    formatting: 1,
    equationsLost: true,
  } as unknown as typeof none;
  const said = importMessage('Paper', some, { threads: 1, byHand: 1 }, false);
  assert.match(
    said,
    /^Added 2 tracked changes and 1 comment from the Word file to “Paper”\./
  );
  assert.match(said, /1 change could not be made in the LaTeX/);
  assert.match(said, /no equations left/);
  assert.match(said, /1 change to formatting only stayed in Word/);
  assert.match(said, /no record of that export/);
});
