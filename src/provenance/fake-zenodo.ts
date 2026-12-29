/** Zenodo's deposit API as far as the app uses it, for the tests. */

interface Dep {
  id: number;
  concept: number;
  published: boolean;
  metadata: Record<string, unknown>;
  files: Map<string, Uint8Array>;
  editing?: boolean;
}

export class FakeZenodo {
  readonly deposits = new Map<number, Dep>();
  /** "POST /api/deposit/depositions", in order. */
  readonly calls: string[] = [];
  /** Answers to give instead, by call. */
  readonly answers = new Map<string, () => Response>();
  token = 'secret';
  base = 'https://zenodo.org';
  private next = 100;

  fetch = async (address: string, init: RequestInit): Promise<Response> => {
    const url = new URL(address);
    const call = `${init.method} ${url.pathname.replace('/api/deposit/depositions', '')}`;
    this.calls.push(call);
    const answer = this.answers.get(call);
    if (answer) return answer();
    const auth = new Headers(init.headers).get('authorization');
    if (url.origin !== this.base || auth !== `Bearer ${this.token}`)
      return this.json({ message: 'no', status: 401 }, 401);
    const body = init.body;
    const file = /^\/api\/files\/b(\d+)\/(.+)$/.exec(url.pathname);
    if (file) {
      const dep = this.deposits.get(Number(file[1]))!;
      dep.files.set(decodeURIComponent(file[2]), body as Uint8Array);
      return this.json({ key: file[2] }, 201);
    }
    if (call === 'POST ') return this.json(this.show(this.add()), 201);
    const [, id, , action, name] =
      /^\/(\d+)(\/(?:actions\/)?([a-z]+)(?:\/(.+))?)?$/.exec(
        url.pathname.replace('/api/deposit/depositions', '')
      ) ?? [];
    const dep = this.deposits.get(Number(id));
    if (!dep) return this.json({ message: 'gone', status: 404 }, 404);
    if (init.method === 'GET') return this.json(this.show(dep));
    if (init.method === 'PUT') {
      if (dep.published && !dep.editing)
        return this.json({ message: 'published' }, 403);
      dep.metadata = (
        JSON.parse(String(body)) as { metadata: Dep['metadata'] }
      ).metadata;
      return this.json(this.show(dep));
    }
    if (init.method === 'DELETE') {
      dep.files.delete(name);
      return new Response(null, { status: 204 });
    }
    if (action === 'newversion') {
      if (this.draftOf(dep)) return this.json({ message: 'draft exists' }, 400);
      const draft = this.add(dep.concept);
      for (const [k, f] of dep.files) draft.files.set(k, f);
      return this.json(this.show(dep), 201);
    }
    dep.editing = action === 'edit';
    if (action === 'publish') dep.published = true;
    return this.json(this.show(dep), 202);
  };

  private json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), { status });

  private add(concept = this.next++): Dep {
    const id = this.next++;
    const dep = {
      id,
      concept,
      published: false,
      metadata: {},
      files: new Map(),
    };
    this.deposits.set(id, dep);
    return dep;
  }

  private draftOf = (dep: Dep) =>
    [...this.deposits.values()].find(
      (d) => d.concept === dep.concept && !d.published
    );

  private show(dep: Dep) {
    const api = `${this.base}/api/deposit/depositions`;
    const draft = this.draftOf(dep);
    const doi = `10.5281/zenodo.${dep.id}`;
    return {
      id: dep.id,
      submitted: dep.published,
      ...(dep.published
        ? { doi, conceptdoi: `10.5281/zenodo.${dep.concept}` }
        : {}),
      metadata: { ...dep.metadata, prereserve_doi: { doi, recid: dep.id } },
      links: {
        html: `${this.base}/${dep.published ? 'records' : 'deposit'}/${dep.id}`,
        bucket: `${this.base}/api/files/b${dep.id}`,
        ...(draft ? { latest_draft: `${api}/${draft.id}` } : {}),
      },
      files: [...dep.files.keys()].map((filename) => ({
        id: filename,
        filename,
      })),
    };
  }
}
