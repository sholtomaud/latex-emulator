# GSSK Studio model capsule (vendored)

- `capsule-v1.schema.json`: the JSON Schema for a capsule's `capsule.json`, copied unchanged
  from [gssk-studio](https://github.com/sholtomaud/gssk-studio) `public/schemas/capsule-v1.schema.json`
  (issue #95, ADR 0034). It is published at the URL in its `$id`.
- `example-capsule.json`: the `capsule.json` the studio writes for its synthetic Reservoir example
  after one run.

A capsule is a folder (or a zip of it) holding a model, its data, its runs and their results,
each file listed with its SHA-256. An article's figures will be bound to its runs. To update,
copy both files again from gssk-studio and run `npm test`.
