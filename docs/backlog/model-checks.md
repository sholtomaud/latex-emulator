# Model-led checks

Open work on the checks that need a model to read the paper: claims, flow, argument, and the submission pass. How these files work: [backlog.md](../backlog.md). The pipeline they run on: [quality.md](quality.md).

## In progress

- **Claim checker** (#58, ADR 0063): done. Follow-ups: readings in
  workspace backups, and trying the prompts on real papers with each
  provider, which cloud sessions can't do.
- **Narrative and flow checker** (#60, ADR 0063): done, with the reverse
  outline. Follow-up: copying or printing the outline.
- **Argument checker** (#59, ADR 0063): the argument's structure is done.
  Waiting on SM: whether to add Z3 (contradictions between statements) and
  whether Lean (formal proofs) is wanted at all.
- **Originality check** (#111, ADR 0064): done, on this device. Follow-ups:
  Crossref Similarity Check and Turnitin (each needs an institution's
  contract), and words split by a hyphen at a line's end in a PDF's text.
- **Submission pass** (#111, ADR 0064): done. Follow-ups: tracked changes in
  the `.bib` file, and trying it on a real paper with each provider.

## For AGENTS.md

- §5: `src/quality/` also keeps what the model checks read (`readings.ts`,
  ADR 0063); add `paper-reading/` (as the model reads it, in the Comments
  view).
- §14: step 14: ✅ the claim checker, and the flow checker with its
  reverse outline, and the argument checker (ADR 0063).
- §5: add `src/quality/originality/` (text shared with other papers) and
  `src/quality/pass/` (the submission pass), both ADR 0064, and
  `submission-pass/` (its summary, in the Comments view).
- §14: step 14: ✅ the originality check and the one-instruction submission
  pass (ADR 0064).
- §8: the originality check (ADR 0064) compares the document on this device;
  its findings are comments.
