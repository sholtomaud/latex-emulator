# 0084: The article's plan is the document and its comments

Status: accepted (December 2026). Issue: #235. Extended by ADRs 0086 (TODOs),
0087 (notes) and 0088 (editing it as Markdown).

## Context

Asked to plan an article, the assistant scattered comments over it and described
the plan in the chat. Nothing showed the plan whole, and nothing approved it. A
section that didn't exist yet could only be described.

## Decision

- **No plan is stored.** The Plan view in the side bar is worked out from the
  document's headings and the open comments (`src/plan/plan.ts`), so there is
  nothing to keep in step with the text.
- **A section that doesn't exist yet is a comment** with a title, what the section
  would say, and a level, on the heading it goes after or in. It may follow
  another suggested section. It shows in its place in the plan, and as a comment
  everywhere else, with the same Approve, Reply and Reject (ADR 0083).
- **Approving one puts its heading in the document** as a tracked change
  (ADR 0035). No model is asked. Its comment moves onto the new heading, and the
  section is "approved, not written" until **Write it** has the assistant write
  it. Approving a plan is not the same as asking for 5,000 words.
- **Order.** Suggestions for one place keep the order they were made in, whichever
  is approved first. Approving one inside another suggested section brings that
  one with it. Rejecting one rejects those inside it.
- **Changing a section that exists** is a comment on its heading, as before. The
  plan shows those comments whole, and only counts the others in the text.
- **Asking.** The box at the top sends a request to the document's chat, which has
  two tools for it: `section_suggest` and `section_revise`. They are commands
  (ADR 0053), so other agents have them too. The reviewer doesn't.

## Alternatives

- **Folding the editor to its headings.** A suggested section has no line to show,
  and the cards beside the text need the height that folding takes away.
- **A plan document.** A second copy to keep in step with the first.

## Consequences

- The plan is kept, backed up and lost with the comments. It isn't in the `.tex`
  until it is approved.
- Rejecting the tracked change of an approved heading takes the section out of the
  plan. Its comment stays in the Comments view, marked as having lost its text.
- An approved section is an empty heading in the PDF until it is written.
- The AI-use record (ADR 0040) counts an approved heading, without the model's name:
  the comment doesn't say which model suggested it.
