import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { plainApacite } from './apacite.ts';

const bbl = readFileSync(
  new URL('../../../fixtures/bibtex/expected/apacite.bbl', import.meta.url),
  'utf8'
);

/** An entry's text, as pdftotext reads it. */
const entries = plainApacite(bbl)
  .split('\\bibitem ')
  .slice(1)
  .map((e) =>
    e
      .replace(/^\[[^]*?\]\{[^}]*\}/, '')
      .replace(/\\newblock/g, '')
      .replace(/\\end\{thebibliography\}/, '')
      .replace(/\\emph|\\url/g, '')
      .replace(/\\doi\{/g, 'doi: {')
      .replace(/\\([&\s])/g, '$1')
      .replace(/[{}]/g, '')
      .replace(/--/g, '–')
      .replace(/~|\s+/g, ' ')
      .trim()
  );

describe('what apacite prints (checked against pdflatex)', () => {
  for (const expected of [
    'An anonymous booklet. (1999). Distributed at the conference.',
    'Aristotle. (-350). Physics. (Manuscript)',
    "Brown, M. T., & Ulgiati, S. (2004, May). Energy quality, emergy, and transformity: H.T. Odum's contributions to quantifying and understanding systems. Ecological Modelling, 178(1–2), 201–213. doi: 10.1016/j.ecolmodel.2003.12.032",
    'de la Fontaine, J. (1668). Fables choisies (first ed., Vol. 1). Paris: Claude Barbin.',
    'Doe, J. (2014). A paper inheriting its proceedings. In J. Smith & J. Doe (Eds.), (pp. 5–9). Energy Press.',
    'Hall, C. A. S., Lambert, J. G., & Balogh, S. B. (2014). EROI of different fuels and the implications for society. In J. Smith & J. Doe (Eds.), Proceedings of the energy policy workshop (p. 141-152). Retrieved from https://example.org/eroi',
    'King, M. L., Jr. (1963, April). Letter from Birmingham jail. Pamphlet. (Widely reprinted)',
    'Li, W. (2015). Short names in bibliographies (MSc thesis). MIT.',
    'Ng, A. Y., Jordan, M. I., et al. (2012). A chapter on learning. In J.-P. Sartre (Ed.), Advances in learning (pp. 1–20). Springer.',
    'Odum, H. T. (1996). Environmental accounting: Emergy and environmental decision making. New York: John Wiley & Sons.',
    'Odum, H. T., & Pinkerton, R. C. (1955a). A second 1955 paper. American Scientist.',
    'R: A language and environment for statistical computing [Computer software manual]. (2023). Vienna, Austria. Retrieved from https://www.R-project.org/',
    'Smith, J., & Doe, J. (Eds.). (2014). Proceedings of the energy policy workshop. Energy Press.',
    'World Health Organization. (2020). Global report on energy and health (Technical Report No. WHO/123). Geneva: WHO.',
  ])
    test(expected.slice(0, 40), () => {
      assert.ok(entries.includes(expected), entries.join('\n'));
    });

  test('labels are natbib’s, with \\BBA for "&" or "and"', () => {
    const plain = plainApacite(bbl).replace(/\{\}/g, '');
    assert.ok(
      plain.includes(
        '[{Odum\\ \\BBA  Pinkerton}(1955a){Odum\\ \\BBA  Pinkerton}]'
      )
    );
    assert.ok(
      plain.includes('[{Hall\\ et al.}(2014){Hall, Lambert,\\ \\BBA  Balogh}]')
    );
  });

  test('another style’s .bbl is left alone', () => {
    assert.equal(plainApacite('\\bibitem{a} \\BPG'), '\\bibitem{a} \\BPG');
  });
});

describe('commands the test library has no entry for', () => {
  const print = (text: string) =>
    plainApacite(`\\APACinsertmetastar {k}${text}`);
  for (const [text, expected] of [
    ['\\PrintOrdinal{2}', '2nd'],
    ['\\PrintOrdinal{13}', '13th'],
    ['\\PrintOrdinal{21}', '21st'],
    ['\\PrintOrdinal{14}', '14th'],
    ['\\APACrefYearMonthDay{2001}{\\APACmonth{03}}{4}', '(2001, March~4)'],
    ['\\APACrefYearMonthDay{2001}{\\APACmonth{x}}{}', '(2001, x)'],
    [
      '\\APACbVolEdTRpgs{2nd \\BEd}{No.~3}{\\BPGS~1}',
      '(2nd ed.; No.~3, pp.~1)',
    ],
    ['\\APACbVolEdTRpgs{}{}{}', ''],
    ['\\APACaddressPublisherEqAuth{Bern}{X}', 'Bern: Author'],
    ['\\APACaddressInstitutionEqAuth{}{X}', 'Author'],
    ['\\APACaddressSchool{Bern}{ETH}', 'ETH, Bern'],
    ['\\APACorigED{A. B}', 'by A. B, Ed.'],
    ['\\APACorigEDS{}', ''],
    ['\\APACorigED{}', ''],
    ['\\APACorigEDS{A}', 'by A, Eds.'],
    ['\\APACorigyearnote{1900}{N}', '(Original work published 1900; N)'],
    ['\\APACorigyearnote{\\bibnodate}{N}', '(N)'],
    [
      '\\APACorigjournalnote{1900}{J}{2}{3}{4}{N}',
      '(Reprinted from \\emph{J}, 1900, \\emph{2}[3], 4; N)',
    ],
    ['\\APACorigjournalnote{}{J}{}{}{}{}', '(Reprinted from \\emph{J})'],
    [
      '\\APACorigbooknote{1900}{E}{T}{2nd}{V}{4}{Bern}{P}{N}',
      '(Reprinted from T, 2nd, V, 4, E, 1900, Bern: P; N)',
    ],
    ['\\APACrefaetitle{A}{a}\\APACrefbetitle{B}{b}', '[a][b]'],
    ['\\APACcitebtitle{B}', '\\emph{B}'],
    ['2001\\BCntIP{2}\\BCntND 1', '2001-b-a'],
    [
      '\\begin{APACrefURL} [1 May] \\url{x} \\end{APACrefURL}',
      'Retrieved 1 May, from \\url{x}',
    ],
    [
      '\\begin{APACrefURLmsg} \\url{x} \\end{APACrefURLmsg}',
      'Message posted to \\url{x}',
    ],
    ['\\AX{A}\\corporateAX{B}\\Bem{c}', '\\emph{c}'],
    ['\\Bem{open', '\\emph{open}'],
    ['\\Bem{a \\} b}', '\\emph{a \\} b}'],
  ])
    test(text, () => assert.equal(print(text), expected));
});
