/**
 * The single registry of supported commands and environments (AGENTS.md §6).
 * The parser reads argument signatures from here; completion, hover, lint and
 * the renderer read the same table.
 *
 * Signatures use xparse letters: `s` = optional star, `o` = optional [arg],
 * `m` = mandatory argument.
 */

export type ArgSpec = 's' | 'o' | 'm';
export type CommandKind =
  'command' | 'declaration' | 'accent' | 'symbol' | 'preamble';

export interface CommandSpec {
  args: ArgSpec[];
  kind: CommandKind;
  /** One-line hover documentation. */
  doc: string;
  /**
   * Mandatory arguments are keys or names (cite keys, labels, URLs, files), not
   * text: characters like _ and # are literal there, not errors.
   */
  raw?: boolean;
}

export interface EnvironmentSpec {
  args: ArgSpec[];
  /** Body is math mode. */
  math: boolean;
  /** `&` is meaningful inside. */
  alignment: boolean;
  doc: string;
}

export function parseSignature(signature: string): ArgSpec[] {
  return signature.split(/\s+/).filter(Boolean) as ArgSpec[];
}

/** Environments llncs.cls defines and other documents make for themselves. */
export const THEOREM_NAMES = [
  'theorem',
  'lemma',
  'corollary',
  'proposition',
  'definition',
  'conjecture',
  'example',
  'exercise',
  'remark',
  'note',
  'case',
  'claim',
  'problem',
  'property',
  'question',
  'solution',
  'proof',
];

const commands = new Map<string, CommandSpec>();
const environments = new Map<string, EnvironmentSpec>();

function cmd(
  names: string | string[],
  signature: string,
  doc: string,
  kind: CommandKind = 'command'
) {
  for (const name of Array.isArray(names) ? names : [names])
    commands.set(name, { args: parseSignature(signature), kind, doc });
}

function env(
  names: string | string[],
  signature: string,
  doc: string,
  { math = false, alignment = false } = {}
) {
  for (const name of Array.isArray(names) ? names : [names])
    environments.set(name, {
      args: parseSignature(signature),
      math,
      alignment: alignment || math,
      doc,
    });
}

// Preamble
cmd(
  'documentclass',
  'o m',
  'Selects the document class and its options.',
  'preamble'
);
cmd('usepackage', 'o m', 'Loads a package.', 'preamble');
cmd('geometry', 'm', 'Sets the page margins (geometry package).', 'preamble');
cmd(
  'pagestyle',
  'm',
  'What heads and foots each page: plain (the page number) or empty.',
  'preamble'
);
cmd('protect', '', 'Keeps the next command whole in a caption or a \\thanks.');
cmd(
  ['raggedbottom', 'flushbottom'],
  '',
  'Whether pages end where their text does, or stretch to one height. The preview’s always do the first.',
  'preamble'
);
cmd(
  'title',
  'o m',
  'Sets the document title used by \\maketitle. acmart: \\title[Running head]{Title}.',
  'preamble'
);
cmd(
  'author',
  'o m',
  'Sets the author(s); separate several with \\and. elsarticle: \\author[a,b]{Name} with affiliation labels.',
  'preamble'
);
cmd(
  'date',
  'm',
  'Sets the date used by \\maketitle (default \\today).',
  'preamble'
);
cmd('and', '', 'Separates authors in \\author.');
cmd(
  ['And', 'AND'],
  '',
  'Conference styles: separates authors in \\author, \\AND on a new line.'
);
cmd(
  'twocolumn',
  'o',
  'Starts a page in two columns, under text across both: \\twocolumn[…].'
);
cmd('vskip', '', 'TeX: a vertical space, \\vskip 6pt.');
cmd('thanks', 'm', 'Adds a footnote to the title or author.');
cmd('maketitle', '', 'Typesets the title block.');

// elsarticle.cls front matter (ADR 0018)
env(
  'frontmatter',
  '',
  'elsarticle: title, authors, addresses, abstract and keywords; typeset at its end.'
);
env('keyword', '', 'elsarticle: keywords, separated by \\sep.');
env(
  'highlights',
  '',
  'elsarticle: 3 to 5 findings, an \\item each, on a page of their own for the journal; the preview leaves them out.'
);
env(
  'graphicalabstract',
  '',
  'elsarticle: a picture that sums the paper up, on a page of its own; the preview leaves it out.'
);
cmd(
  'journal',
  'm',
  'elsarticle: the journal named in the "Preprint submitted to" footer.',
  'preamble'
);
cmd(
  ['address', 'affiliation'],
  'o m',
  'elsarticle: an author address, labelled for \\author[label].'
);
cmd(
  'ead',
  'o m',
  'elsarticle: the previous author’s e-mail address (\\ead[url]{…} for a web page).'
);
cmd(
  ['cortext', 'fntext', 'tnotetext'],
  'o m',
  'elsarticle: a title-page note, labelled for \\corref/\\fnref/\\tnoteref.'
);
cmd(
  ['corref', 'fnref', 'tnoteref'],
  'm',
  'elsarticle: marks an author or the title with a labelled note.'
);
cmd('sep', '', 'elsarticle: separates keywords.');

// llncs.cls front matter (ADR 0073)
cmd('subtitle', 'm', 'llncs: a line under the title.', 'preamble');
cmd(
  'institute',
  'm',
  'llncs: the authors’ addresses, separated by \\and and numbered for \\inst.',
  'preamble'
);
cmd('inst', 'm', 'llncs: the number of an author’s \\institute.');
cmd('orcidID', 'm', 'llncs: an author’s ORCID iD.');
cmd(
  ['titlerunning', 'authorrunning'],
  'm',
  'llncs: the short form for the head of each page (class option runningheads).',
  'preamble'
);
cmd(
  ['toctitle', 'tocauthor'],
  'm',
  'llncs: the form for the volume’s contents.',
  'preamble'
);
cmd(
  'keywords',
  'm',
  'Keywords: llncs separates them by \\and, in the abstract; acmart and apa7 by commas, before \\maketitle.'
);
cmd('ackname', '', 'llncs: the heading “Acknowledgments.”');
cmd('discintname', '', 'llncs: the heading “Disclosure of Interests.”');
env('credits', '', 'llncs: acknowledgements and declarations, in small type.');

// IEEEtran.cls (ADR 0076)
cmd(
  'markboth',
  'm m',
  'IEEEtran: the running heads, \\markboth{Journal, volume, date}{Author: Title}.',
  'preamble'
);
cmd(
  'IEEEauthorblockN',
  'm',
  'IEEEtran: authors’ names, in a conference paper.'
);
cmd(
  'IEEEauthorblockA',
  'm',
  'IEEEtran: their affiliation, in a conference paper.'
);
cmd('IEEEmembership', 'm', 'IEEEtran: an author’s grade of membership.');
cmd(
  'IEEEauthorrefmark',
  'm',
  'IEEEtran: a mark joining an author to an affiliation.'
);
cmd(
  'IEEEcompsocitemizethanks',
  'm',
  'IEEEtran: affiliations, an \\IEEEcompsocthanksitem each.'
);
cmd('IEEEcompsocthanksitem', 'o', 'IEEEtran: one affiliation.');
cmd(
  'IEEEPARstart',
  'm m',
  'IEEEtran: the first word, \\IEEEPARstart{T}{his}, with a first letter two lines tall.'
);
cmd(
  ['IEEEoverridecommandlockouts', 'IEEEpeerreviewmaketitle'],
  '',
  'IEEEtran: for the class; nothing to see here.',
  'preamble'
);
env('IEEEkeywords', '', 'IEEEtran: the index terms, after the abstract.');
env('IEEEproof', 'o', 'IEEEtran: a proof, which ends with a filled box.');
env(
  ['IEEEbiography', 'IEEEbiographynophoto'],
  'o m',
  'IEEEtran: an author’s biography, at the end of a journal paper.'
);

// ICML's style file (ADR 0081)
cmd('icmltitle', 'm', 'ICML: the title, in \\twocolumn[…].');
cmd('icmltitlerunning', 'm', 'ICML: a short title for the running heads.');
env('icmlauthorlist', '', 'ICML: the authors, an \\icmlauthor for each.');
cmd(
  'icmlauthor',
  'm m',
  'ICML: \\icmlauthor{Name}{keys}: an author, and the keys of their affiliations and symbols.'
);
cmd(
  'icmlsetsymbol',
  'm m',
  'ICML: \\icmlsetsymbol{equal}{*}: a mark that authors can have.'
);
cmd('icmlaffiliation', 'm m', 'ICML: the affiliation with this key.');
cmd(
  'icmlcorrespondingauthor',
  'm m',
  'ICML: whom to write to, and their e-mail address.'
);
cmd('icmlkeywords', 'm', 'ICML: keywords, which are not printed.');
cmd(
  'printAffiliationsAndNotice',
  'm',
  'ICML: the affiliations and the notice, at the foot of the first column.'
);
cmd(
  'icmlEqualContribution',
  '',
  'ICML: “Equal contribution”, in \\printAffiliationsAndNotice.'
);

// acmart.cls (ADR 0077)
cmd(
  'shortauthors',
  '',
  'acmart: the authors in the running heads: \\renewcommand{\\shortauthors}{…}.',
  'preamble'
);
cmd(
  'email',
  'o m',
  'llncs: an e-mail address in \\institute. acmart and revtex: the last author’s.'
);
cmd(
  'affiliation',
  'o m',
  'Where the authors before it work. acmart: \\institution, \\city, \\country…'
);
cmd('additionalaffiliation', 'm', 'acmart: another affiliation, as a note.');
cmd(['institution', 'position'], 'm', 'acmart: in an \\affiliation.');
cmd('department', 'o m', 'acmart: in an \\affiliation.');
cmd(
  ['streetaddress', 'city', 'state', 'postcode', 'country'],
  'm',
  'acmart: in an \\affiliation. Every one needs a \\country.'
);
cmd(
  'orcid',
  'm',
  'acmart: the last author’s ORCID, which the PDF links the name to.'
);
cmd(
  'authornote',
  'm',
  'acmart: a note about the last author. apa7: the note at the foot of the title page.'
);
cmd('authornotemark', 'o', 'acmart: the mark of an \\authornote again.');
cmd(['titlenote', 'subtitlenote'], 'm', 'acmart: a note about the title.');
cmd('authorsaddresses', 'm', 'acmart: the authors’ addresses, in other words.');
cmd(
  'ccsdesc',
  'o m',
  'acmart: a concept from dl.acm.org/ccs, \\ccsdesc[500]{General~Specific}. 500 is bold and 300 italic.',
  'preamble'
);
cmd(
  'received',
  'o m',
  'acmart and revtex: when the paper was received.',
  'preamble'
);
cmd(
  'acmConference',
  'o m m m',
  'acmart: \\acmConference[Short]{Name}{Date}{Place}.',
  'preamble'
);
cmd('acmJournal', 'm', 'acmart: the journal, by its code: TOCHI.', 'preamble');
cmd(
  ['acmVolume', 'acmNumber', 'acmArticle', 'acmYear', 'acmMonth'],
  'm',
  'acmart: where the paper appears.',
  'preamble'
);
cmd(
  ['acmBooktitle', 'acmISBN', 'acmSubmissionID', 'acmArticleSeq'],
  'm',
  'acmart: where the paper appears.',
  'preamble'
);
cmd(
  'setcopyright',
  'm',
  'acmart: whose the copyright is: acmlicensed, acmcopyright, rightsretained, cc or none.',
  'preamble'
);
cmd(
  'acmDOI',
  'm',
  'acmart: the paper’s DOI, without https://doi.org/.',
  'preamble'
);
cmd('setcctype', 'o m', 'acmart: which Creative Commons licence.', 'preamble');
cmd('copyrightyear', 'm', 'acmart: the year of the copyright.', 'preamble');
cmd(
  'settopmatter',
  'm',
  'acmart: what the title page prints: printacmref, printccs, printfolios.',
  'preamble'
);
cmd('citestyle', 'm', 'acmart: acmnumeric or acmauthoryear.', 'preamble');
cmd(
  'setcitestyle',
  'm',
  'natbib: how citations look: numbers, authoryear, square, round.',
  'preamble'
);
cmd('Description', 'o m', 'acmart: what a figure shows, for who can’t see it.');
cmd('grantsponsor', 'm m m', 'acmart: who paid for the work.');
cmd('grantnum', 'o m m', 'acmart: a grant’s number.');
env('CCSXML', '', 'acmart: the concepts, for ACM’s computers.');
env('acks', '', 'acmart: the acknowledgments, left out of an anonymous copy.');
env('teaserfigure', '', 'acmart: a figure across the page, under the authors.');
env(
  ['anonsuppress', 'printonly', 'screenonly'],
  '',
  'acmart: text for some copies of the paper.'
);

// revtex4-2.cls (ADR 0078)
cmd('noaffiliation', '', 'revtex: the authors before it have no affiliation.');
cmd(
  'collaboration',
  'm',
  'revtex: the collaboration the authors before it belong to.'
);
cmd(
  'altaffiliation',
  'o m',
  'revtex: another affiliation, as a note: \\altaffiliation[Also at ]{…}.'
);
cmd('homepage', 'o m', 'revtex: the last author’s web page, as a note.');
cmd(
  ['firstname', 'surname'],
  'm',
  'revtex: which part of an author’s name this is.'
);
cmd(
  'preprint',
  'm',
  'revtex: a preprint number, at the top of the first page.'
);
cmd('pacs', 'm', 'revtex: PACS numbers, printed with the option showpacs.');
cmd(
  ['revised', 'accepted', 'published'],
  'o m',
  'revtex: when that happened, printed with the \\date.'
);
cmd('squeezetable', '', 'revtex: the table after it is in \\scriptsize.');
cmd('onlinecite', 'o o m', 'revtex: the citation’s numbers without brackets.');
cmd('textcite', 'o o m', 'revtex: a citation in the text, as \\citet.');
cmd(
  ['bibnamefont', 'bibfnamefont', 'citenamefont', 'enquote', 'translation'],
  'm',
  'APS’s bibliographies: a part of an entry.'
);
cmd('BibitemShut', 'm', 'APS’s bibliographies: how an entry ends.');
cmd('BibitemOpen', '', 'APS’s bibliographies: an entry starts.');
cmd('selectlanguage', 'm', 'babel: the language of the text after it.');
env(
  ['acknowledgments', 'acknowledgements'],
  '',
  'revtex: the acknowledgments, under a heading (none in a Letter).'
);
env('ruledtabular', '', 'revtex: a tabular as wide as the column, with rules.');
env('widetext', '', 'revtex: text as wide as the page, for long equations.');

// apa7.cls (ADR 0079)
cmd(
  'shorttitle',
  'm',
  'apa7: the running head, printed in capitals.',
  'preamble'
);
cmd(
  'authorsnames',
  'o m',
  'apa7: the authors, between commas, with the numbers of their affiliations: \\authorsnames[1,{1,2}]{A, B}.',
  'preamble'
);
cmd(
  'authorsaffiliations',
  'm',
  'apa7: the affiliations, between commas; braces around one that has a comma.',
  'preamble'
);
cmd(
  'abstract',
  'm',
  'apa7: the abstract, before \\maketitle, which prints it on its own page.',
  'preamble'
);
cmd(
  ['course', 'professor', 'duedate'],
  'm',
  'apa7: on a student paper’s title page (the option stu).',
  'preamble'
);
cmd('note', 'm', 'apa7: a line under the affiliations.', 'preamble');
cmd('addORCIDlink', 'm m', 'apa7: a name and its ORCID, in the \\authornote.');
cmd(
  ['figurenote', 'tablenote'],
  'm',
  'apa7: a note under a figure or a table.'
);

// Theorems: llncs defines these; elsewhere \newtheorem does
cmd(
  'newtheorem',
  's m o m o',
  'Defines a theorem-like environment: \\newtheorem{name}[counter]{Title}[within].',
  'preamble'
);
cmd(
  'theoremstyle',
  'm',
  'amsthm: how the \\newtheorem’s after it look: plain, definition or remark.',
  'preamble'
);
cmd('qed', '', 'Ends a proof with a box at the right margin.');
env(
  THEOREM_NAMES,
  'o',
  'A theorem-like environment: llncs defines it, and in other classes \\newtheorem does.'
);

// Sectioning
cmd('chapter', 's o m', 'report: starts a numbered chapter on a new page.');
cmd(
  'appendix',
  's o',
  'Letters the chapters or sections after it: Appendix A, B… IEEEtran: the paper’s only appendix, \\appendix[Title]. revtex: \\appendix* when there is only one.'
);
cmd('appendices', '', 'IEEEtran: each \\section after it is an appendix.');
cmd(
  'section',
  's o m',
  'Starts a numbered section (\\section* is unnumbered).'
);
cmd('subsection', 's o m', 'Starts a numbered subsection.');
cmd('subsubsection', 's o m', 'Starts a numbered subsubsection.');
cmd('paragraph', 's o m', 'Starts a run-in paragraph heading.');
cmd('subparagraph', 's o m', 'Starts a run-in subparagraph heading.');

// Text styles
cmd('emph', 'm', 'Emphasises text (italic, or upright inside italic).');
cmd('textbf', 'm', 'Bold text.');
cmd('textit', 'm', 'Italic text.');
cmd('textsl', 'm', 'Slanted text.');
cmd('textsc', 'm', 'Small capitals.');
cmd('texttt', 'm', 'Typewriter (monospaced) text.');
cmd('textrm', 'm', 'Roman (serif) text.');
cmd('textsf', 'm', 'Sans-serif text.');
cmd('textup', 'm', 'Upright text.');
cmd('textmd', 'm', 'Medium-weight text.');
cmd('MakeUppercase', 'm', 'Text in capitals.');
cmd('MakeLowercase', 'm', 'Text without capitals.');
cmd('textnormal', 'm', 'Text in the document’s normal font.');
cmd('underline', 'm', 'Underlined text.');

// Declarations (affect the rest of the current group)
cmd(
  [
    'bfseries',
    'mdseries',
    'itshape',
    'slshape',
    'upshape',
    'scshape',
    'ttfamily',
    'rmfamily',
    'sffamily',
    'normalfont',
    'em',
  ],
  '',
  'Font declaration: applies to the rest of the current group.',
  'declaration'
);
cmd(
  [
    'tiny',
    'scriptsize',
    'footnotesize',
    'small',
    'normalsize',
    'large',
    'Large',
    'LARGE',
    'huge',
    'Huge',
  ],
  '',
  'Size declaration: applies to the rest of the current group.',
  'declaration'
);
cmd(
  ['centering', 'raggedright', 'raggedleft'],
  '',
  'Alignment declaration for the current group.',
  'declaration'
);

// Paragraphs and spacing
cmd('par', '', 'Ends the current paragraph.');
cmd('noindent', '', 'Starts the next paragraph without indentation.');
cmd('indent', '', 'Indents the start of a paragraph.');
cmd('newline', '', 'Breaks the line.');
cmd('\\', 's o', 'Breaks the line.');
cmd('newpage', '', 'Ends the page.');
cmd('clearpage', '', 'Ends the page.');
cmd(
  'item',
  'o',
  'Starts a list item; the optional argument replaces the label.'
);

// Notes and references
cmd('footnote', 'o m', 'Adds a footnote.');
cmd('label', 'm', 'Labels the current section or equation for \\ref.');
cmd('sqrt', 'o m', 'Square root (math); \\sqrt[n]{x} is an nth root.');
cmd('tableofcontents', '', 'Table of contents, from the sections.');
cmd('listoffigures', '', 'A list of the figures’ captions.');
cmd('listoftables', '', 'A list of the tables’ captions.');
cmd(
  'numberwithin',
  'm m',
  'amsmath: numbers a counter within another: \\numberwithin{equation}{section}.',
  'preamble'
);
cmd(['nonumber', 'notag'], '', 'No number for this equation line (amsmath).');
cmd('tag', 's m', 'Custom equation number (amsmath).');

// natbib (author–year and numerical citations) and BibTeX
cmd('cite', 's o o m', 'Citation: Author [Year] with natbib, [n] without.');
cmd(['citet', 'Citet'], 's o o m', 'Textual citation: Author [Year].');
cmd(['citep', 'Citep'], 's o o m', 'Parenthetical citation: [Author, Year].');
cmd(
  ['citealt', 'Citealt'],
  's o o m',
  'Textual citation without brackets: Author Year.'
);
cmd(
  ['citealp', 'Citealp'],
  's o o m',
  'Parenthetical citation without brackets: Author, Year.'
);
cmd(['citeauthor', 'Citeauthor'], 's o o m', 'The cited work’s authors.');
cmd('citefullauthor', 'o o m', 'The cited work’s full author list.');
cmd('citeyear', 's o o m', 'The cited work’s year.');
cmd('citeyearpar', 's o o m', 'The cited work’s year in brackets.');
cmd('citenum', 'm', 'The cited work’s number.');
cmd(
  'nocite',
  'm',
  'Add works to the bibliography without citing them; \\nocite{*} adds all.'
);
cmd(
  'bibliography',
  'm',
  'Typeset the bibliography from the reference library (BibTeX).'
);
cmd(
  'bibliographystyle',
  'm',
  'BibTeX style for the bibliography, e.g. plainnat.',
  'preamble'
);
cmd('bibitem', 'o m', 'An entry in thebibliography: \\bibitem[label]{key}.');
cmd('newblock', '', 'Separates the blocks of a bibliography entry.');
cmd(
  'natexlab',
  'm',
  'natbib: the letter distinguishing works by the same authors and year.'
);
cmd(
  ['bibinfo', 'bibfield'],
  'm m',
  'ACM’s bibliographies: what a part of an entry is, and its text.'
);
cmd(
  ['showarticletitle', 'shownote', 'showDOI', 'showURL'],
  'm',
  'ACM’s bibliographies: a part of an entry.'
);
cmd(
  ['showISBNx', 'showISBNxiii', 'showISSN', 'showLCCN', 'showCODEN'],
  'm',
  'ACM’s bibliographies: a number that isn’t printed.'
);
cmd('showeprint', 'o m', 'ACM’s bibliographies: where the preprint is.');
cmd('url', 'm', 'A URL, typeset in typewriter type.');
cmd('doi', 'm', 'A DOI, as "doi: …".');
cmd('ref', 'm', 'Number of a labelled item.');
cmd('eqref', 'm', 'Equation number in parentheses.');
cmd('pageref', 'm', 'Page of a labelled item.');

// Symbols and logos
cmd('today', '', 'Today’s date.', 'symbol');
cmd('LaTeX', '', 'The LaTeX logo.', 'symbol');
cmd('TeX', '', 'The TeX logo.', 'symbol');
cmd(['ldots', 'dots', 'textellipsis'], '', 'Ellipsis …', 'symbol');
cmd('textbackslash', '', 'Backslash \\', 'symbol');
cmd(
  'textasciicircum',
  '',
  'Circumflex ^ (^ alone starts a superscript).',
  'symbol'
);
cmd('textasciitilde', '', 'Tilde ~ (~ alone is a tie).', 'symbol');
cmd(
  [
    'textendash',
    'textemdash',
    'textbullet',
    'textquoteleft',
    'textquoteright',
    'textquotedblleft',
    'textquotedblright',
    'S',
    'P',
    'dag',
    'ddag',
    'copyright',
    'textregistered',
    'texttrademark',
    'pounds',
    'ss',
    'ae',
    'AE',
    'oe',
    'OE',
    'o',
    'O',
    'aa',
    'AA',
    'l',
    'L',
    'i',
    'j',
  ],
  '',
  'Text symbol.',
  'symbol'
);
cmd(
  ['%', '$', '&', '#', '_', '{', '}'],
  '',
  'Escaped special character.',
  'symbol'
);
cmd(' ', '', 'Interword space (control space).', 'symbol');
cmd(',', '', 'Thin space.', 'symbol');
cmd(['-', '/', '@'], '', 'Spacing/hyphenation control.', 'symbol');

// Accents
cmd(
  [
    "'",
    '`',
    '^',
    '"',
    '~',
    '=',
    '.',
    'u',
    'v',
    'H',
    'c',
    'r',
    'd',
    'b',
    'k',
    't',
  ],
  'm',
  'Accent over or under the next character.',
  'accent'
);

// Environments
env('document', '', 'The document body.');
env('itemize', '', 'Bulleted list.');
env('enumerate', '', 'Numbered list.');
env('description', '', 'Description list: \\item[term] text.');
env('center', '', 'Centred lines.');
env('flushleft', '', 'Left-aligned lines.');
env('flushright', '', 'Right-aligned lines.');
env('quote', '', 'Short indented quotation.');
env('quotation', '', 'Indented quotation with paragraph indentation.');
env('abstract', '', 'The abstract.');
env('titlepage', '', 'A page of your own design, with no number.');
env(
  ['verbatim', 'verbatim*'],
  '',
  'Text exactly as typed, in typewriter font.'
);
env(
  ['equation', 'equation*', 'displaymath', 'math'],
  '',
  'Displayed equation.',
  { math: true }
);
env(
  ['align', 'align*', 'gather', 'gather*', 'multline', 'multline*'],
  '',
  'Displayed equations (amsmath).',
  { math: true }
);
env('tabular', 'o m', 'A table.', { alignment: true });
env(
  ['table', 'table*'],
  'o',
  'A table float (shown where it is written; \\caption numbers it).'
);
env(
  ['figure', 'figure*'],
  'o',
  'A figure float (shown where it is written; \\caption numbers it).'
);
cmd('caption', 'o m', 'Numbered caption of a figure or table.');
env(
  'lstlisting',
  'o',
  'Program code (listings): \\begin{lstlisting}[language=Python, caption=…] … \\end{lstlisting}.'
);
cmd(
  'lstinline',
  'o m',
  'Inline code (listings): \\lstinline|x = 1| or \\lstinline[language=C]{int x;}.'
);
cmd(
  'lstset',
  'm',
  'Sets listings options for the code that follows: \\lstset{language=Python, basicstyle=\\ttfamily}.'
);
cmd(
  'lstdefinestyle',
  'm m',
  'Names a set of listings options, used with style=name.'
);
cmd(
  'includegraphics',
  'o m',
  'An image from this document’s Images (graphicx): \\includegraphics[width=\\linewidth]{name}. PNG and JPEG are shown; PDF figures appear as a framed box.'
);
cmd(
  ['textwidth', 'linewidth', 'columnwidth', 'hsize'],
  '',
  'The width of the text, for a length: width=0.8\\linewidth.'
);
cmd(
  'graphicspath',
  'm',
  'Folders \\includegraphics also searches: \\graphicspath{{figs/}}.',
  'preamble'
);
cmd('hline', '', 'A horizontal rule across the table.');
cmd('cline', 'm', 'A rule under columns a–b: \\cline{a-b}.');
cmd(
  'multicolumn',
  'm m m',
  'A cell spanning columns: \\multicolumn{n}{spec}{text}.'
);
cmd(['toprule', 'midrule', 'bottomrule'], 'o', 'booktabs rule.');
// The (lr){a-b} after \cmidrule is read by the table renderer.
cmd('cmidrule', '', 'booktabs rule under columns: \\cmidrule(lr){a-b}.');
cmd('tabularnewline', '', 'Ends a table row.');
env('thebibliography', 'm', 'The bibliography: \\bibitem entries.');

// Pseudocode (ADR 0016): algorithm.sty's float, algpseudocode's commands.
env(
  'algorithm',
  'o',
  'An algorithm float, ruled (algorithm.sty; shown where it is written, \\caption numbers it).'
);
env(
  'algorithmic',
  'o',
  'Pseudocode (algpseudocode): \\begin{algorithmic}[1] numbers every line, [n] every n-th.'
);
cmd('State', '', 'A statement: one line of the algorithm.');
cmd('Statex', '', 'An unnumbered line with no statement.');
cmd('Require', '', 'The algorithm’s input, after a bold “Require:”.');
cmd('Ensure', '', 'The algorithm’s output, after a bold “Ensure:”.');
cmd('Return', '', 'Prints a bold “return”.');
cmd('Call', 'm m', 'A procedure call: \\Call{Name}{args} prints Name(args).');
cmd('Comment', 'm', 'A comment, flush right after ▷.');
cmd(['If', 'ElsIf'], 'm', 'if/else if … then: \\If{condition} … \\EndIf.');
cmd('Else', '', 'The else branch of an \\If.');
cmd(
  ['While', 'For', 'ForAll'],
  'm',
  'A loop: \\While{condition} … \\EndWhile (\\EndFor for \\For).'
);
cmd('Repeat', '', 'repeat … \\Until{condition}.');
cmd('Until', 'm', 'Ends a \\Repeat loop: until condition.');
cmd('Loop', '', 'An endless loop, to \\EndLoop.');
cmd(
  ['Procedure', 'Function'],
  'm m',
  '\\Procedure{Name}{args} … \\EndProcedure (\\EndFunction).'
);
cmd(
  ['EndIf', 'EndFor', 'EndWhile', 'EndLoop', 'EndProcedure', 'EndFunction'],
  '',
  'Closes its block, printing “end …” (not with the noend option).'
);

// Keys, labels and URLs are not text.
/** Commands that cite (natbib and classic \\cite), not counting \\nocite. */
export const CITE_COMMANDS: ReadonlySet<string> = new Set([
  'cite',
  'citet',
  'Citet',
  'citep',
  'Citep',
  'citealt',
  'Citealt',
  'citealp',
  'Citealp',
  'citeauthor',
  'Citeauthor',
  'citefullauthor',
  'citeyear',
  'citeyearpar',
  'citenum',
  'onlinecite',
  'textcite',
]);

for (const name of [
  ...CITE_COMMANDS,
  'nocite',
  'bibliography',
  'bibliographystyle',
  'bibitem',
  'label',
  'ref',
  'eqref',
  'pageref',
  'url',
  'doi',
  'acmDOI',
  'orcid',
  'documentclass',
  'usepackage',
  'includegraphics',
  'graphicspath',
])
  commands.get(name)!.raw = true;

export function lookupCommand(name: string): CommandSpec | undefined {
  return commands.get(name);
}

export function lookupEnvironment(name: string): EnvironmentSpec | undefined {
  return environments.get(name);
}

export function commandNames(): string[] {
  return [...commands.keys()];
}

export function environmentNames(): string[] {
  return [...environments.keys()];
}
