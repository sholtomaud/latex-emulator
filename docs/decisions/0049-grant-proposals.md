# 0049: Grant proposals, and limits the author writes down

Status: accepted (December 2026, #73).

## Context

Funders refuse proposals over a page limit, in small type or with narrow
margins, before anyone reads them. #73 asks for templates and checks for NIH,
NSF, ERC, UKRI and the ARC. The submission packs (ADR 0047) hold a venue's
rules as data, but a proposal differs from a paper: it has several parts, each
with its own limit, and the funder sets the page itself. The emulator ignored
the `geometry` package, so it couldn't lay those pages out.

## Decision

- **One document, many parts.** A proposal is one `.tex` whose parts are
  sections, each starting a page. A `SectionRule` can now limit pages, lines
  and sentences, sit inside another section, count the references after it,
  and refuse web addresses. Funders take the parts as separate PDFs; the
  report says to print one part's pages at a time.
- **The real page.** `src/latex/classes/geometry-package.ts` works out the
  page from the `geometry` options as geometry.sty does; its tests hold what
  pdflatex logs for 20 sets of options, and `fixtures/geometry-basic`
  compares the lines. An option it can't apply is a warning, never ignored
  in silence. `\pagestyle{empty}` leaves out the page number, which NIH and
  the ARC add themselves.
- **Format rules** (`format.ts`) read the type size, margins, paper and line
  spacing off that page.
- **Limits the author writes down** (`limits.ts`). UKRI's word limits differ
  between calls, as every buyer's do in a tender. A comment under a heading,
  `% limit: 750 words` (or characters, pages, lines), sets one. It works with
  any pack, wins over the pack's own limit, and is an ordinary comment to
  LaTeX.
- **Budget justification** (`budget.ts`): each row of the section's table that
  costs something must be explained in its text, and "Start it" adds a
  paragraph. The sums are already a lint rule (ADR 0041).
- **Biosketches.** NIH and NSF accept only what SciENcv makes, so there is no
  biosketch PDF here. A template holds the NIH text fields with their
  character limits. ERC's CV and UKRI's narrative CV are parts of their
  templates.

## Consequences

- Rules carry the date they were read and a link. The ERC rules are the 2027
  Starting and Consolidator calls', read in the copy a university hosts; the
  ARC's page limits are from a university's guide to DP27. Advanced and
  Synergy grants differ and aren't covered.
- LaTeX's 11pt is 10.95pt. NSF names Computer Modern at 11 points, and the
  report passes 11pt with a note that 12pt leaves no doubt.
- The ERC wants a header on every page, which the app can't print. The
  template has the `fancyhdr` lines, commented out, and the report says so.
- Footnotes are set at the end of the document (ADR 0003), outside their
  part. The report warns when a pack has page limits.
