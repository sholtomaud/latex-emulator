/**
 * How graphicx finds the file for \includegraphics{name}: pdftex.def's
 * \DeclareGraphicsExtensions order when the name has no known extension,
 * trying the document's folder and then each \graphicspath directory
 * (\Ginput@path) for every extension.
 */
export const GRAPHICS_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.mps',
  '.jpeg',
  '.jbig2',
  '.jb2',
  '.PDF',
  '.PNG',
  '.JPG',
  '.JPEG',
  '.JBIG2',
  '.JB2',
] as const;

/** The stored name `arg` refers to, or null if there is none. */
export function resolveGraphic(
  arg: string,
  names: readonly string[],
  graphicsPath: readonly string[] = []
): string | null {
  const have = new Set(names);
  const base = arg.trim().replace(/^(\.\/)+/, '');
  const dirs = [
    '',
    ...graphicsPath.map((d) =>
      d.replace(/^(\.\/)+/, '').replace(/([^/])$/, '$1/')
    ),
  ];
  const known = GRAPHICS_EXTENSIONS.some((ext) => base.endsWith(ext));
  const candidates = known ? [''] : GRAPHICS_EXTENSIONS;
  for (const ext of candidates)
    for (const dir of dirs) {
      const name = dir + base + ext;
      if (have.has(name)) return name;
    }
  return null;
}

/** What the preview draws for an \includegraphics argument (#122). */
export interface PreviewGraphic {
  /** The file it names: pdflatex's own choice where there is one. */
  name: string;
  /** The SVG drawn in place of `name`, a PDF, which browsers can't draw. */
  drawn?: string;
  /** Written with its .svg, which pdflatex can't include. */
  unreadable?: true;
}

/**
 * resolveGraphic, for a host's files that may hold SVGs (ADR 0033). The
 * argument is what pdflatex will read, so a file it finds comes first. A
 * PDF is drawn from the SVG of the same name. An SVG with neither beside it
 * answers to its name with no extension, or with .png: an exported project
 * has a PNG of it under that name.
 */
export function resolvePreviewGraphic(
  arg: string,
  names: readonly string[],
  graphicsPath: readonly string[] = []
): PreviewGraphic | null {
  const name = resolveGraphic(arg, names, graphicsPath);
  if (name !== null) {
    const svg = name.replace(/\.pdf$/i, '.svg');
    return svg !== name && names.includes(svg)
      ? { name, drawn: svg }
      : { name };
  }
  const written = arg.trim();
  const unreadable = written.endsWith('.svg');
  // pdf first in GRAPHICS_EXTENSIONS: ask for each SVG under that name.
  const svgs = names.filter((n) => n.endsWith('.svg'));
  const found = resolveGraphic(
    written.replace(/\.(svg|png)$/, ''),
    svgs.map((n) => n.replace(/\.svg$/, '.pdf')),
    graphicsPath
  );
  if (found === null || /\.pdf$/i.test(written)) return null;
  return {
    name: found.replace(/\.pdf$/, '.svg'),
    ...(unreadable ? { unreadable } : {}),
  };
}
