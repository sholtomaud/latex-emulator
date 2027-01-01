# 0093: Scrolling the LaTeX, the page and the comments together

Status: accepted (January 2027). Issue: #251.

## Context

The editor and the page scrolled separately, so the same passage had to be
found twice. They differ in height: a figure is one line of LaTeX and half a
page, and a comment in the source is nothing on the page.

## Decision

- **A Lock scrolling button** in the bar above the page. One click turns it off
  again, to compare two distant parts. Off by default; remembered in this
  browser.
- **Passages are matched, not percentages.** The render tree knows the source of
  each piece of the page (ADR 0043). Each source line that the page shows is a
  place whose height is measured in both views, and between two places the
  scrolling goes in proportion. What the page sets elsewhere, such as footnotes,
  is left out: only places that go down the page in the source's order count.
- **The tops are matched**, so a section scrolled to the top of one view is at the
  top of the other. Over the last screenful the matched line slides to the foot,
  so that both ends are reached together.
- **One view leads**, the one the reader scrolled last. A view remembers where the
  lock put it, and a scroll event from there is its own echo: nothing is sent
  back. When the page is drawn again it returns to the editor. The editor never
  moves for that, because someone may be typing in it.
- **Comments.** The cards already follow the view they are beside. The lock also
  publishes the passage in view, and the Comments view scrolls to the first open
  comment on it, unless it is being typed in. Any other view can listen for the
  passage too, wherever it is placed.

## Consequences

- While locked, the page is drawn with its source positions, as it is for marks.
- Places are measured once after each drawing, not on each scroll.
- In two-column classes the page goes down twice. Only the longest run of text in
  order is matched there, so the rest is approximate.
- Near the end of a document a section may be in view rather than at the top.
