/** archive.org as far as the app asks it, for the tests. */
export class FakeArchive {
  /** Page address → the time of its copy, as 14 digits. */
  readonly copies = new Map<string, string>();
  /** Page address → what the reference checker says. */
  readonly pages = new Map<string, Record<string, unknown>>();
  /** Item name → its files' SHA-1s. */
  readonly items = new Map<string, string[]>();
  readonly asked: string[] = [];
  /** An answer to give to everything instead. */
  answer: (() => Response) | null = null;

  fetch = async (address: string, init?: RequestInit): Promise<Response> => {
    init?.signal?.throwIfAborted();
    this.asked.push(address);
    if (this.answer) return this.answer();
    const url = new URL(address);
    const about = url.searchParams.get('url') ?? '';
    const json = (v: unknown, status = 200) =>
      new Response(JSON.stringify(v), { status });
    if (url.pathname === '/wayback/available') {
      const timestamp = this.copies.get(about);
      return json({
        url: about,
        archived_snapshots: timestamp
          ? {
              closest: {
                available: true,
                url: `http://web.archive.org/web/${timestamp}/${about}`,
                timestamp,
                status: '200',
              },
            }
          : {},
      });
    }
    if (url.pathname === '/services/context/iari/v2/check-url') {
      const page = this.pages.get(about);
      return page ? json(page) : json({ error: 'no' }, 500);
    }
    const files = this.items.get(url.pathname.replace('/metadata/', ''));
    return json(
      files
        ? {
            metadata: { title: 'x' },
            files: files.map((sha1) => ({ name: 'f', sha1 })),
          }
        : {}
    );
  };
}
