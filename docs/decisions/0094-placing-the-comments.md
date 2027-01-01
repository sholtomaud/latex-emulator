# 0094: Moving and pinning the comments

Status: accepted (January 2027). Issue: #252.

## Context

The app chose where the cards for comments and changes went: beside the page while
it showed marks (ADR 0043), otherwise beside the editor (ADR 0035), and only in a
pane at least 520 px wide. They could not be kept in one place. With marks on and
the page closed, they were beside the closed page, where nobody could see them.

## Decision

- **Four choices**, behind the pin at the foot of the cards and in the Comments
  view: place automatically (the default, as before), or pin beside the LaTeX,
  beside the page, or at the window's edge. Choosing a place pins them there. The
  choice is remembered in this browser.
- **Never beside a closed pane.** Automatic or pinned, they go to the pane that is
  open. Pinned beside the page, they return there when it opens again.
- **Pinned, they keep their place.** The layout (`pane-layout.ts`) makes room for
  them first, so the side bar and the chat float sooner. They stay when there is
  nothing to show, and say so.
- **At the window's edge** they have a column of their own after every other panel.
  They are level with the LaTeX, or with the page while only that shows.
- **One set of cards shows at a time.** There is one `<review-margin>` in each
  place, and `reviewPlace()` picks which shows. Nothing is moved in the DOM, so a
  reply being typed on a change is kept (`change-card.ts`), but one on a comment is
  lost when the place changes.

## Consequences

- In a window too narrow for the pinned place, they are placed automatically. When
  nothing fits, as on a phone, the Comments view has them.
- The page is drawn with its source positions while the cards are level with it,
  as it is for marks.
- Dragging the panel, and changing its width, are not offered.
