# 0036: AI inline suggestions while typing

Status: accepted (December 2026, #130).

## Context

The assistant (ADR 0023) answers in its pane and the reviewer (ADR 0025)
leaves comments, but nothing helped with the sentence being written. The
maintainer expected suggestions at the cursor, as code editors have. What
looked like suggestions that disappeared were Monaco's word popup (#128).

## Decision

- **Grey text after the cursor**, from Monaco's own inline completions
  (`contrib/inlineCompletions`). Tab accepts, Escape dismisses, one undo
  takes accepted text back.
- **Off by default, per document.** "Suggest as I type" in the
  assistant's pane needs "Let the assistant read this document", as the
  reviewer does, and turns off with it.
- **When.** After 500 ms without a key, at the end of a line of prose, in a
  paragraph with at least 10 letters. Never in maths, comments, verbatim,
  keys, labels or command names (the prose runs lint uses decide). Any key
  cancels a request that is waiting or on its way.
- **Typing along keeps it.** While the author types the suggested letters
  the rest stays, with no new request (`InlineSuggester`). Once accepted
  or typed to its end, nothing is asked until the author types on.
- **What is sent** (AGENTS.md §9): up to 3,000 characters before the
  cursor and 800 after it, to the chat's provider, with fixed
  instructions. Never the whole document, and no tools.
- **What is kept of the reply** (`cleanSuggestion`): at most one sentence,
  on one line. A suggestion with a citation, reference or label is
  dropped, because an invented key prints as `?`; so is one whose braces
  or dollars don't pair. The rest of a longer reply is cancelled.
- **The model** is the chat's, except for Claude, where it is
  `claude-haiku-5-5` with thinking off: the chat's default thinks before
  it answers, which is too slow here. Assistant setup has a field for
  another one per provider.
- **A failure pauses suggestions** and says why in the pane, as for the
  reviewer. Changing the provider, model, key, document or switch tries
  again.

## Consequences

- Each pause at the end of a line is one request, about 1,000 tokens in
  and a sentence out. The author pays for them, hence off by default.
- A local model that thinks before answering will be slow; setup can name a
  smaller one.
- Embedded editors (ADR 0032) have no assistant and get no suggestions;
  they do get the command, environment and label completions.
- Tested with a mocked model only. The wait and the quality with live
  providers are still to be measured.
