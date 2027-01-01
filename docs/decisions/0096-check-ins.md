# 0096: Check-ins, within a limit

Status: accepted (January 2027). Built in `src/check-in/` and
`src/components/check-in-settings/`. Issue: #265.

## Context

The assistant acts only when asked, or on one changed paragraph at a time
(ADR 0025). Nobody looks at how the whole document is coming along. An assistant
that wakes up by itself also spends by itself, and the author pays for it.

## Decision

**Looking is free.** At each check-in the app compares the document with the last
time: words, paragraphs changed, headings added, sections written, questions asked
and settled, errors. It keeps counts, headings and fingerprints, not the text. Whether
or not a model may be asked, the chat panel says what changed since the author was last
there: a visit ends after four hours without a change.

**The model is asked only when all of these hold:**

- The author switched it on for this document, and lets the assistant read it. Off
  by default.
- The page can be seen, and nothing has been typed for a minute.
- It wasn't asked in the last 30 minutes.
- Enough has changed: 150 words, 3 paragraphs, a heading added, removed or written
  under, or 3 questions asked or settled.
- More than 3 things are waiting. With fewer, they all show anyway.
- The request fits the limit.

**What is sent** is the headings, the counts, what changed, and up to 20 entries of
the list (ADR 0095) as they are shown: at most 6,000 bytes, never the paragraphs.
Comments may quote the text, and their words are in it.

**What comes back** is up to three entries of that list, in order, each with a
sentence, and a sentence on the whole. It can't add an entry or change anything, so
a comment that tries to instruct the model can at worst reorder the list.

**The model** is the one used for suggestions (ADR 0036), which for Claude is a
small, cheap one. No tools.

**The limit** is in tokens a month, 100,000 to begin with, set by the author:

- The most a request could use is taken from the limit before it is sent: one token
  for each byte, more than any text takes, and the longest reply allowed. What it
  didn't use is given back when the provider says what it did. So the limit holds
  if the page is closed halfway or the provider doesn't say.
- A request that doesn't fit isn't sent, and the panel says why and when the count
  starts again.
- A record that can't be read allows nothing.
- A browser that doesn't keep the count is not trusted with a limit: nothing is sent.
- A local server is free, and has no limit.
- Claude's server-side fallback is off for it, so only the one model is asked.

**A failure stops it** until the author asks again, so it can't spend by retrying.
**Check now** ignores what has changed, and not the limit.

## Alternatives

- **A limit in money.** Prices differ by model and change. Only OpenRouter reports a
  cost. Tokens are what every provider reports.
- **A fixed timer.** It would pay to hear that nothing has changed.
- **Running while the app is closed.** That takes a server and the author's key on
  it. The app has neither.

## Consequences

- After time away, the first check-in comes a minute after opening.
- The limit covers check-ins only. The chat, the reviewer and suggestions aren't
  counted. They could share it later.
- Two tabs could send at the same moment and each miss the other's reservation.
  So the limit is read and written under a lock (`navigator.locks`).
- The thresholds are guesses, to be adjusted with use.
