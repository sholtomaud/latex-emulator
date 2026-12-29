/** The author's profile, kept with the career records (ADR 0062). */
import { Store } from '../core/store.ts';
import type { CareerStore } from './papers.ts';
import { NO_PROFILE, parseProfile } from './profile.ts';
import type { Profile } from './profile.ts';

const ID = 'profile';

export class ProfileRecord {
  readonly store = new Store<{ profile: Profile }>({ profile: NO_PROFILE });
  private db: CareerStore;
  private now: () => number;
  private loaded: Promise<void> | null = null;

  constructor(db: CareerStore, now: () => number) {
    this.db = db;
    this.now = now;
  }

  load(): Promise<void> {
    return (this.loaded ??= this.db.all().then((rows) => {
      const row = rows.find((r) => r.id === ID);
      this.store.setState({ profile: parseProfile(row?.value) ?? NO_PROFILE });
    }));
  }

  save(changes: Partial<Profile>): Promise<void> {
    return this.load().then(() =>
      this.restore({
        ...this.store.getState().profile,
        ...changes,
        updatedAt: this.now(),
      })
    );
  }

  /** As it is: from a backup. */
  async restore(profile: Profile): Promise<void> {
    await this.load();
    this.store.setState({ profile });
    await this.db.put(ID, profile);
  }

  /** For a backup; null when nothing was filled in. */
  async saved(): Promise<Profile | null> {
    await this.load();
    const { profile } = this.store.getState();
    return profile.updatedAt ? profile : null;
  }
}
