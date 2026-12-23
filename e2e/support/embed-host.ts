import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

/**
 * A host page for the built embed package (dist-embed/, ADR 0032), as
 * another site would vendor it: under a sub-path, with a CSP that allows
 * nothing but its own origin. The page's inline styles and the images the
 * host itself supplies are its only exceptions.
 *   node e2e/support/embed-host.ts <port>
 */
const DIST = join(import.meta.dirname, '../../dist-embed');
const BASE = '/vendor/latex/';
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

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

createServer((req, res) => {
  const path = normalize(new URL(req.url ?? '/', 'http://host').pathname);
  const headers = { 'Content-Security-Policy': CSP };
  if (path === '/') {
    res.writeHead(200, { ...headers, 'Content-Type': 'text/html' });
    res.end(PAGE);
    return;
  }
  const file = join(DIST, path.slice(BASE.length));
  if (
    !path.startsWith(BASE) ||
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
}).listen(Number(process.argv[2]));
