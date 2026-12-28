/**
 * Write the project folders the app's "Download project (.zip)" would make
 * (ADR 0015, phase A), for the starter document and every fixture, so
 * scripts/check-projects.sh can compile them with real pdflatex + bibtex:
 *
 *   node scripts/export-projects.ts <out-dir>
 *
 * Each fixture's .bib files become the references library and its images/
 * files become the document's Images at their base names, as importing them
 * in the app does. The folders come from the same buildProject() the app
 * uses, so this checks the app's layout, not a copy of it.
 *
 * Each is also written as its arXiv package (ADR 0037), in arxiv-<folder>/,
 * with buildArxivPackage(). They all compile, so a pre-flight that finds a
 * blocking problem in one is wrong, and fails here.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { buildProject } from '../src/workspace/project.ts';
import type { ProjectInput } from '../src/workspace/project.ts';
import { buildArxivPackage } from '../src/submission/arxiv-package.ts';
import { academicCv, biosketch } from '../src/career/cv.ts';
import { NO_PROFILE } from '../src/career/profile.ts';
import { myWorks } from '../src/career/works.ts';
import { beamer, visualAbstract } from '../src/outreach/make.ts';
import { coverLetter } from '../src/submission/cover-letter.ts';
import { preflight } from '../src/submission/preflight.ts';
import { CLASS_FORMATS } from '../src/templates/formats/index.ts';
import { applyEdits, switchFormat } from '../src/templates/switch.ts';
import type { Format } from '../src/templates/switch.ts';
import { TEMPLATES } from '../src/templates/templates.ts';
import { SAMPLE_DOCUMENT } from '../src/store/sample-document.ts';
import { SAMPLE_REFERENCES } from '../src/store/sample-references.ts';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/export-projects.ts <out-dir>');

const inputs: ProjectInput[] = [
  {
    name: 'A Short Example',
    source: SAMPLE_DOCUMENT,
    bibFiles: { references: SAMPLE_REFERENCES },
    images: [],
  },
];
for (const name of readdirSync('fixtures').sort()) {
  const dir = join('fixtures', name);
  if (!existsSync(join(dir, 'input.tex'))) continue;
  const files = readdirSync(dir);
  const imageDir = join(dir, 'images');
  inputs.push({
    name: `fixture ${name}`,
    source: readFileSync(join(dir, 'input.tex'), 'utf8'),
    bibFiles: Object.fromEntries(
      files
        .filter((f) => f.endsWith('.bib'))
        .map((f) => [f.slice(0, -4), readFileSync(join(dir, f), 'utf8')])
    ),
    images: existsSync(imageDir)
      ? readdirSync(imageDir)
          .sort()
          .map((f) => ({
            name: basename(f),
            bytes: readFileSync(join(imageDir, f)),
          }))
      : [],
  });
}

// A CV and biosketches of someone in the sample references (ADR 0062).
const cv = (() => {
  const profile = {
    ...NO_PROFILE,
    name: 'Howard T. Odum',
    post: 'Professor',
    affiliation: 'University of Florida & elsewhere',
    email: 'h_odum@example.org',
    orcid: '0000-0002-1825-0097',
    interests: 'energy in ecosystems',
    education: '1951; PhD, Zoology; Yale University',
    awards: '1987; Crafoord Prize',
  };
  const works = myWorks({ references: SAMPLE_REFERENCES }, profile);
  return { profile, works, papers: [] };
})();
if (!cv.works.length) throw new Error('The sample CV has no publications.');
for (const [name, source] of [
  ['cv academic', academicCv(cv)],
  ['cv nih', biosketch('nih', cv)],
  ['cv nsf', biosketch('nsf', cv)],
])
  inputs.push({ name, source, bibFiles: {}, images: [] });

const bstStyles = Object.fromEntries(
  readdirSync('src/assets/bst')
    .filter((f) => f.endsWith('.bst'))
    .map((f) => [
      f.slice(0, -4),
      readFileSync(join('src/assets/bst', f), 'utf8'),
    ])
);

function write(path: string, bytes: Uint8Array) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

let problems = 0;
for (const input of inputs) {
  const project = buildProject(input);
  for (const name of project.missingBibs) {
    console.error(`${project.folder}: ${name}.bib is not in its library`);
    problems++;
  }
  for (const f of project.files) write(join(out, f.path), f.bytes);
  console.log(`${project.folder}: ${project.files.length} files`);

  const arxiv = { ...input, name: `arxiv ${input.name}`, bstStyles };
  const { files, bibliography } = buildArxivPackage(arxiv);
  for (const f of files)
    write(join(out, `arxiv-${project.folder}`, f.path), f.bytes);
  console.log(
    `arxiv-${project.folder}: ${files.length} files, bibliography: ${bibliography}`
  );
  for (const f of preflight(arxiv))
    if (f.severity === 'error') {
      console.error(`arxiv-${project.folder}: ${f.code}: ${f.message}`);
      problems++;
    }
}
// The cover letter the app drafts from a paper (ADR 0047).
const paper = inputs.find((i) => i.name === 'fixture elsarticle-basic')!;
writeAlone('cover letter', coverLetter(paper.source, 'Elsevier'));

// The page and the slides of a communication kit (ADR 0062).
writeAlone(
  'kit visual abstract',
  visualAbstract(
    'TITLE: Light & growth\nQUESTION: Does light matter?\nMETHOD: 12 plots_a\nFINDING: 5% more\nTAKEAWAY: Let light in.',
    {
      authors: ['Ann Lee', 'Bo Kim'],
      link: 'https://doi.org/10.1000/a_b%20c',
      figure: '',
    }
  )
);
writeAlone(
  'kit slides',
  beamer(
    '# Light matters & 5% more\n- [FIGURE: 2]\n- Plots_a and #3\nNotes: Say why.\n# Questions?',
    { title: 'Light & growth', authors: ['Ann Lee', 'Bo Kim'] }
  )
);

/**
 * A venue's style isn't ours to ship: one that takes any option and does
 * nothing checks the rest. ICML's has a title page of its own commands.
 */
function standIn(file: string): string {
  const commands = [
    ['icmltitlerunning', 1],
    ['icmltitle', 1],
    ['icmlsetsymbol', 2],
    ['icmlauthor', 2],
    ['icmlaffiliation', 2],
    ['icmlcorrespondingauthor', 2],
    ['icmlkeywords', 1],
    ['printAffiliationsAndNotice', 1],
    ['icmlEqualContribution', 0],
  ];
  return [
    '\\DeclareOption*{}',
    '\\ProcessOptions',
    ...(file.startsWith('icml')
      ? [
          '\\RequirePackage{natbib}',
          '\\newenvironment{icmlauthorlist}{}{}',
          ...commands.map(([name, n]) => `\\newcommand{\\${name}}[${n}]{}`),
        ]
      : []),
    '',
  ].join('\n');
}

/** A project of just a .tex, and any files beside it. */
function writeAlone(name: string, source: string, beside: string[] = []) {
  const project = buildProject({ name, source, bibFiles: {}, images: [] });
  for (const f of project.files) write(join(out, f.path), f.bytes);
  for (const file of beside)
    write(
      join(out, project.folder, file),
      new TextEncoder().encode(standIn(file))
    );
}

// Every template a document can start from, and every fixture switched to
// another class (ADR 0048), with its library and figures.
for (const t of TEMPLATES)
  writeAlone(`template ${t.id}`, t.source, t.styleFile ? [t.styleFile] : []);
for (const input of inputs) {
  const { class: from } =
    CLASS_FORMATS.find((f) => input.source.includes(`{${f.class}}`)) ??
    CLASS_FORMATS[0];
  const others = CLASS_FORMATS.map((f) => f.class).filter((c) => c !== from);
  // The title pages and citations go to every class, the rest to one.
  const targets = /article-basic|natbib|llncs/.test(input.name)
    ? others
    : others.slice(0, 1);
  for (const target of targets) {
    const { edits } = switchFormat(input.source, target as Format);
    const project = buildProject({
      ...input,
      name: `switched ${input.name} to ${target}`,
      source: applyEdits(input.source, edits),
    });
    for (const f of project.files) write(join(out, f.path), f.bytes);
  }
}
if (problems) process.exit(1);
