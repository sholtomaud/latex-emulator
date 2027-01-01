import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

/**
 * A host page for the built embed package (dist-embed/, ADR 0032), as
 * another site would vendor it: under a sub-path, with a CSP that allows
 * nothing but its own origin. The page's inline styles and the images the
 * host itself supplies are its only exceptions.
 *   node e2e/support/embed-host.ts <port>
 *
 * /workbench is a page with a <latex-workbench>. /framed is one that has it
 * in an iframe from another origin (127.0.0.1 instead of localhost) and
 * drives it with the client module alone (ADR 0056). /hosted has the whole
 * app (dist-hosted/, ADR 0101) in an iframe and keeps its paper.
 */
const PORT = Number(process.argv[2]);
const HOST_ORIGIN = `http://localhost:${PORT}`;
const FRAME_ORIGIN = `http://127.0.0.1:${PORT}`;
const DIST = join(import.meta.dirname, '../../dist-embed');
const BASE = '/vendor/latex/';
const HOSTED_DIST = join(import.meta.dirname, '../../dist-hosted');
const HOSTED_BASE = '/vendor/app/';
const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
].join('; ');

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>A strict host</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="${BASE}monaco.css" />
    <script type="module" src="${BASE}latex-emulator.js"></script>
  </head>
  <body style="margin: 0; display: grid; grid-template-columns: 1fr 1fr; height: 100vh">
    <latex-source-editor></latex-source-editor>
    <latex-document></latex-document>
  </body>
</html>
`;

const page = (title: string, head: string, body: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${title}</title>
    <link rel="icon" href="data:," />
    ${head}
  </head>
  <body style="margin: 0">${body}</body>
</html>
`;

const PACKAGE = `<link rel="stylesheet" href="${BASE}monaco.css" />
    <script type="module" src="${BASE}latex-emulator.js"></script>`;
const FULL = 'style="display: block; width: 100%; height: 100vh; border: 0"';

const PAGES: Record<string, string> = {
  '/': PAGE,
  '/workbench': page(
    'A workbench',
    PACKAGE,
    `<latex-workbench style="height: 100vh"></latex-workbench>`
  ),
  '/frame': page(
    'A workbench for other sites',
    `${PACKAGE}\n    <script type="module" src="/frame.js"></script>`,
    `<latex-workbench style="height: 100vh"></latex-workbench>`
  ),
  '/framed': page(
    'A host with an iframe',
    '<script type="module" src="/framed.js"></script>',
    `<iframe title="Paper" src="${FRAME_ORIGIN}/frame" ${FULL}></iframe>`
  ),
};

PAGES['/hosted'] = page(
  'An app with a paper',
  '<script type="module" src="/hosted.js"></script>',
  `<iframe title="Paper" src="${HOSTED_BASE}index.html?hosted=journal" ${FULL}></iframe>`
);

const SCRIPTS: Record<string, string> = {
  '/frame.js': `import { serveFrame } from '${BASE}latex-emulator.js';
serveFrame(document.querySelector('latex-workbench'), { hosts: ['${HOST_ORIGIN}'] });
`,
  '/framed.js': `import { connectFrame } from '${BASE}latex-emulator-client.js';
window.paper = connectFrame(document.querySelector('iframe'), '${FRAME_ORIGIN}');
`,
  '/hosted.js': `import { connectApp } from '${HOSTED_BASE}latex-emulator-client.js';
window.heard = [];
window.app = connectApp(document.querySelector('iframe'), location.origin).then((app) => {
  for (const type of ['latex-change', 'latex-paper', 'latex-figure-open'])
    app.addEventListener(type, (e) => window.heard.push([type, e.detail]));
  return app;
});
`,
};

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.html': 'text/html',
};

createServer((req, res) => {
  const path = normalize(new URL(req.url ?? '/', 'http://host').pathname);
  const headers = {
    'Content-Security-Policy':
      path === '/framed' ? `${CSP}; frame-src ${FRAME_ORIGIN}` : CSP,
  };
  const own = PAGES[path] ?? SCRIPTS[path];
  if (own) {
    const type = path in PAGES ? 'text/html' : 'text/javascript';
    res.writeHead(200, { ...headers, 'Content-Type': type });
    res.end(own);
    return;
  }
  const [dist, base] = path.startsWith(HOSTED_BASE)
    ? [HOSTED_DIST, HOSTED_BASE]
    : [DIST, BASE];
  const file = join(dist, path.slice(base.length));
  if (
    !path.startsWith(base) ||
    !statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404, headers).end();
    return;
  }
  res.writeHead(200, {
    ...headers,
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
  });
  createReadStream(file).pipe(res);
}).listen(PORT);
