# 0104. A host's look, and the page in its own window

Status: accepted (January 2027)

## Context

In GSSK Studio's Write pane (ADR 0101) the app kept its own navy and slate and
followed the system's light or dark setting, so it looked like another product
(#304). In a window of about 980 px, Chat covered the whole editor and the page
showed at 36% (#305). The maintainer also asked for the page on a second screen
(#306).

## Decision

**The host says how the app looks.** `setTheme` on the app's interface (1.4.0)
takes light or dark, six colours named by what they are for, and a font.
`src/theme/` maps them to the properties the app's styles already use, and to
the editor's theme. Nothing in it knows the studio. Dark is chosen by
`data-scheme` on the page's root, and by the system only where a host hasn't
said. The last theme is a preference under the host's name, so that the app
starts in it rather than flashing its own. Red and amber for problems, and the
colours of changes and comments, stay the app's: they have a meaning. The paper
stays white, because that is how it prints.

Colours are turned into `#rrggbb` when they arrive. The editor takes no other
form, and it means that nothing but a colour gets into the styles.

**The text is never covered by two panels.** Chat narrows to keep a column, as
the side bar does. Where both can't have one, opening either closes the other.
In a host the toolbar is lower, and Automatic zoom fills a narrow pane with the
text when the whole page would be under 65%.

**The preview moves to its window, rather than being copied.** The window is
opened blank with the app's origin and styles, and `<latex-preview>` itself is
moved into it. There is still one preview. Marks, comments, locked scrolling, the
zoom bar, measuring and print work as they did, with no messages between two
copies to keep in step. Moving an iframe loads it again, so the frame starts
again each time. Closing either window puts it back or takes it away.

## Consequences

- Printing from the app's window while the page is in its own opens the print
  dialog there.
- Code that looks for the preview asks `previewDocument()`, and an observer of
  something in it is made in the window it is in.
- The browser gives a window in the background little time, so the page can lag
  while the app's window is minimised.
- The window's address is `about:blank`, and the author drags it to the other
  screen. Putting it there for them needs a permission (backlog).
