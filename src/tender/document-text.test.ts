import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentText } from './document-text.ts';
import { zip } from '../util/zip.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const docx = (body: string) =>
  zip(
    [
      {
        path: 'word/document.xml',
        bytes: bytes(
          `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`
        ),
      },
    ],
    new Date(0)
  );

test('a Word file: its paragraphs, table cells and entities', async () => {
  const file = await docx(
    '<w:p w:rsidR="1"><w:r><w:t>3.1</w:t><w:tab/><w:t xml:space="preserve">A &amp; B </w:t></w:r><w:r><w:t>must&#8217;s</w:t></w:r></w:p>' +
      '<w:p/>' +
      '<w:del><w:r><w:delText>gone</w:delText></w:r></w:del>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>R7</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Bidders must sign.</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
  );
  assert.strictEqual(
    await documentText('T.docx', file),
    '3.1 A & B must’s\n\n\n\nR7 Bidders must sign.\n\n'
  );
});

test('text files are read as they are, and web pages without their tags', async () => {
  assert.strictEqual(await documentText('a.txt', bytes('1 A.\n')), '1 A.\n');
  assert.strictEqual(await documentText('a.md', bytes('# A')), '# A');
});

test('what can’t be read says what to do instead', async () => {
  await assert.rejects(
    documentText('T.pdf', bytes('%PDF-1.7')),
    /Open T\.pdf, select all its text, and paste it/
  );
  await assert.rejects(documentText('T.doc', bytes('x')), /can’t read T\.doc/);
  await assert.rejects(documentText('T.docx', bytes('x')), /T\.docx/);
  await assert.rejects(
    documentText(
      'T.docx',
      await zip([{ path: 'a', bytes: bytes('') }], new Date(0))
    ),
    /isn’t a Word document/
  );
});
