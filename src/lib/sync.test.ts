import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { TubeWellDB, _setDb, db, ensureSeed } from './db';
import { dedupeStartingPrice } from './sync';

describe('sync: starting price from two phones', () => {
  beforeEach(async () => {
    _setDb(new TubeWellDB(`sync-${Math.random()}`));
    await ensureSeed();
  });

  it('keeps only the oldest starting price and marks the extra for upload', async () => {
    const [mine] = await db.rates.toArray();
    // The cloud copy from the first phone (older) arrives after sign-in.
    await db.rates.put({ id: 'cloud-seed', rate: 500, fromAt: 0, createdAt: mine.createdAt - 1000, updatedAt: mine.createdAt - 1000, deleted: 0, synced: 1 });
    expect(await dedupeStartingPrice()).toBe(true);
    const live = (await db.rates.toArray()).filter((r) => !r.deleted);
    expect(live.map((r) => r.id)).toEqual(['cloud-seed']);
    const removed = await db.rates.get(mine.id);
    expect(removed?.deleted).toBe(1);
    expect(removed?.synced).toBe(0);
    expect(await dedupeStartingPrice()).toBe(false);
  });

  it('leaves real price changes alone', async () => {
    await db.rates.put({ id: 'later', rate: 600, fromAt: Date.now(), createdAt: Date.now(), updatedAt: Date.now(), deleted: 0, synced: 0 });
    expect(await dedupeStartingPrice()).toBe(false);
    expect((await db.rates.toArray()).filter((r) => !r.deleted)).toHaveLength(2);
  });
});
