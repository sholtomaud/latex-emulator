/**
 * A bare host for the embeddable components (ADR 0032), used by
 * e2e/specs/embed.spec.ts: the files come from this page, edits come back
 * to it ("saved"), and the two components are wired together only here.
 */
import '../src/embed/index.ts';
import type {
  LatexDocumentComponent,
  LatexRenderedDetail,
  LatexSourceEditorComponent,
} from '../src/embed/index.ts';

const START = `\\documentclass{article}
\\title{Embedded}
\\author{A Host}
\\begin{document}
\\maketitle
Written in a host page.
\\end{document}
`;

const editor = document.querySelector(
  'latex-source-editor'
) as LatexSourceEditorComponent;
const doc = document.querySelector('latex-document') as LatexDocumentComponent;
const saved = document.querySelector<HTMLElement>('#saved')!;

editor.value = START;
doc.source = START;
editor.addEventListener('latex-change', (e) => {
  const text = (e as CustomEvent<string>).detail;
  doc.source = text;
  saved.textContent = text;
});
doc.addEventListener('latex-rendered', (e) => {
  const { source, renderDiagnostics } = (e as CustomEvent<LatexRenderedDetail>)
    .detail;
  editor.renderDiagnostics = { source, diagnostics: renderDiagnostics };
});
