/**
 * The career records in the browser (ADR 0062), kept in IndexedDB (in
 * memory when unavailable).
 */
import { KitStore } from '../outreach/kit-store.ts';
import { MemoryCareer, Papers } from './papers.ts';
import type { CareerStore } from './papers.ts';
import { ProfileRecord } from './profile-record.ts';

let ready: Promise<CareerStore> | null = null;
const db = () =>
  (ready ??= import('../storage/career-db.ts')
    .then((m): Promise<CareerStore> => m.IndexedDbCareer.open())
    .catch(() => new MemoryCareer()));

export const careerStore: CareerStore = {
  put: async (id, value) => (await db()).put(id, value),
  delete: async (id) => (await db()).delete(id),
  all: async () => (await db()).all(),
};

export const papers = new Papers(careerStore, () => Date.now());
export const profileRecord = new ProfileRecord(careerStore, () => Date.now());

export const kits = new KitStore(careerStore);
