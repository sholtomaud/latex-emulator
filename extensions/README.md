# Extensions in this build

Each folder here is an extension that ships with the app (ADR 0069):
`<id>/manifest.json`, and `<id>/main.js` if it has code. `npm run build`
puts them in the app, so they are cached for offline use and updated with it:
a new version arrives with the next release, after the user's **Reload**.

An institution that hosts its own copy adds its folders here before building.
They are on from the start, run in the same closed frame as any other, and
can be switched off under **Extensions**.

How to write one: [docs/extensions.md](../docs/extensions.md).
