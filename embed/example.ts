/**
 * An example host for the embeddable components (docs/embedding.md): a page
 * with a model of its own, whose diagram and chart go into the paper beside
 * it and stay up to date. Tested by e2e/specs/embed-figures.spec.ts.
 */
import '../src/embed/index.ts';
import type { HostFigure } from '../src/embed/index.ts';
import { downloadBlob } from '../src/util/download.ts';
import { zip } from '../src/util/zip.ts';
import { chartSvg, diagramSvg } from './example-figures.ts';

const $ = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const paper = document.querySelector('latex-workbench')!;
const inflow = $<HTMLInputElement>('#inflow');
const status = $('[role=status]');

// What the author can choose from, and the files behind the names.
const diagram: HostFigure = {
  name: 'figures/diagram.svg',
  title: 'Model diagram',
  caption: 'The model: rain fills a tank, which drains.',
};
const chart: HostFigure = {
  name: 'figures/levels.svg',
  title: 'Water level over time',
  caption: 'Water in the tank over a simulated run.',
};
const draw = () => {
  const svg = (text: string) => new Blob([text], { type: 'image/svg+xml' });
  paper.images = {
    [diagram.name]: svg(diagramSvg(inflow.valueAsNumber)),
    [chart.name]: svg(chartSvg(inflow.valueAsNumber)),
  };
};

paper.value = `\\documentclass{article}
\\usepackage{graphicx}
\\title{Water in a tank}
\\author{An Example Host}
\\begin{document}
\\maketitle
Rain fills the tank, and the tank drains in proportion to what it holds.

\\end{document}
`;
paper.figures = [diagram, chart];
draw();
// The model changed: its figures in the paper follow.
inflow.addEventListener('input', draw);

const insert = (figure: HostFigure) => () => void paper.insertFigure(figure);
$('#insert-diagram').addEventListener('click', insert(diagram));
$('#insert-chart').addEventListener('click', insert(chart));

paper.addEventListener('latex-rendered', (e) => {
  const n = e.detail.figures.length;
  status.textContent = `${n} ${n === 1 ? 'figure' : 'figures'} in the paper`;
});
paper.addEventListener('latex-figure-open', (e) => {
  // A real host would show the diagram or the run here.
  status.textContent = `Open ${e.detail.name}`;
});

$('#pdf').addEventListener('click', () => void paper.print());
$('#project').addEventListener('click', async () => {
  const files = await paper.projectFiles();
  const entries = await Promise.all(
    Object.entries(files).map(async ([path, blob]) => ({
      path: `paper/${path}`,
      bytes: new Uint8Array(await blob.arrayBuffer()),
    }))
  );
  const bytes = await zip(entries);
  downloadBlob(
    'paper.zip',
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
  );
});
