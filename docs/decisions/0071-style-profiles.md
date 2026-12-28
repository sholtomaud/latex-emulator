# 0071: Style profiles

Status: accepted (December 2026, #62).

## Context

Supervisors repeat the same comments to every student. #62 asks for a style
profile that a supervisor or lab writes once and every student's document is
checked against, locally, with readiness lights per chapter and an AI audit
on demand. Nor could a lint rule be switched off until now (ADR 0026).
Readiness per section or chapter exists (ADR 0050).

## Decision

**A profile is data in a file** (`<name>.style.json`), written in a form in
the Comments view, exported, and imported by whoever gets it. It holds:

- rules by code: off, info, warning or error;
- words to avoid, each with what to write instead or without;
- the longest sentence, and em dashes per 1,000 words of a section;
- required sections, the document class and its options, reference styles;
- guidance in words, for the model.

**It comes from someone else, so nothing in it runs.** Phrases are literal
text, not patterns. Values of the wrong kind are dropped and everything has
a maximum size. Syntax errors can't be switched off: a style can't hide that
a document doesn't compile.

**The limits are lint rules** (`banned-phrase`, `long-sentence`, `em-dashes`,
`required-section`, `house-format`), warnings by default, silent without a
profile. So they are markers in the editor, count towards readiness, and
their single fixes are applied and checked like any other.

**The author has the last word on their document.** Each check has a switch
there, with or without a profile. Saving a profile takes the switches in.

**The audit is a model check** (ADR 0050), "House style", which runs with
the others when the profile has guidance. Changed guidance checks every
paragraph again.

**Storage** is its own IndexedDB database, `latex-emulator-styles`:
profiles by name, and each document's choice and switches.

## Consequences

- A new version of a profile reaches a student when they import the file
  again. It replaces the one of the same name.
- A supervisor sees nothing of a student's document or switches: there is
  no server.
- Workspace backups don't hold profiles yet; the exported file is the copy.
- Line spacing and margins aren't rules: the emulator doesn't support
  setspace, or geometry's options.
