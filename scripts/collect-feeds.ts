// Collect the public feeds into a folder (ADR 0068). Runs in GitHub Actions:
// .github/workflows/feeds.yml.
//   node scripts/collect-feeds.ts <out dir> [address of the published feeds]
// The published feeds keep a source's entries when it fails today.
import fs from 'node:fs';
import path from 'node:path';
import { collectFeed } from '../src/feeds/collect/collect.ts';
import { FEEDS } from '../src/feeds/collect/sources.ts';
import { parseFeed } from '../src/feeds/feed.ts';

const [out, published] = process.argv.slice(2);
if (!out)
  throw new Error('usage: node scripts/collect-feeds.ts <out dir> [address]');

async function last(file: string) {
  if (!published) return null;
  const response = await fetch(new URL(file, published));
  // None yet, the first time. Any other failure must not empty the feeds.
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${response.url}: ${response.status}`);
  return parseFeed(await response.text());
}

fs.mkdirSync(out, { recursive: true });
for (const [file, sources] of Object.entries(FEEDS)) {
  const feed = await collectFeed(sources, await last(file), {
    fetch,
    pause: (ms) => new Promise((done) => setTimeout(done, ms)),
    now: new Date(),
  });
  fs.writeFileSync(path.join(out, file), JSON.stringify(feed));
  // On the run's page: what each source gave, with one entry to look at. A
  // problem is a warning; the earlier entries are published again.
  console.log(`${file}: ${feed.items.length} entries`);
  for (const s of feed.sources) {
    const its = feed.items.filter((o) => o.id.startsWith(`${s.id}:`));
    const described = its.filter((o) => o.summary).length;
    const example = JSON.stringify(its.find((o) => o.summary) ?? its[0] ?? {});
    console.log(
      `::notice title=${s.name}::${its.length} entries, ${described} with a summary. ${example}`
    );
    if (s.problem) console.log(`::warning title=${s.name}::${s.problem}`);
  }
}
