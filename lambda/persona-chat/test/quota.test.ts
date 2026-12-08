import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { QuotaError, QuotaStore } from '../src/quota';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { FakeDb } from './helpers';

const setup = (env: NodeJS.ProcessEnv = {}) => {
  const db = new FakeDb();
  const cfg = loadConfig({ COUNTERS_TABLE: 'c', ...env });
  return { db, q: new QuotaStore(db as unknown as DynamoDBClient, cfg) };
};
const T = new Date('2026-12-07T10:00:30Z');
const kind = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof QuotaError ? e.kind : 'other'));

describe('QuotaStore', () => {
  it('defaults match the spec caps', () => {
    const c = loadConfig({});
    expect([c.dailyUserCap, c.monthlyUserCap, c.minuteUserCap, c.globalDailyCap]).toEqual([20, 200, 3, 650]);
  });
  it('reports remaining quota', async () => {
    const { q } = setup();
    const r = await q.reserve('u', T);
    expect([r.dailyRemaining, r.monthlyRemaining]).toEqual([19, 199]);
  });
  it('rejects the 21st daily message with user_quota', async () => {
    const { q } = setup({ MINUTE_USER_CAP: '100' });
    for (let i = 0; i < 20; i++) await q.reserve('u', T);
    expect(await kind(q.reserve('u', T))).toBe('user_quota');
  });
  it('rejects the 4th message in a minute as burst', async () => {
    const { q } = setup();
    for (let i = 0; i < 3; i++) await q.reserve('u', T);
    expect(await kind(q.reserve('u', T))).toBe('burst');
  });
  it('rejects the monthly overflow', async () => {
    const { q } = setup({ MINUTE_USER_CAP: '100', DAILY_USER_CAP: '100', MONTHLY_USER_CAP: '2' });
    await q.reserve('u', T);
    await q.reserve('u', T);
    expect(await kind(q.reserve('u', T))).toBe('user_quota');
  });
  it('stops at the global daily cap and gives the user counters back', async () => {
    const { q, db } = setup({ GLOBAL_DAILY_CAP: '2' });
    await q.reserve('a', T);
    await q.reserve('b', T);
    expect(await kind(q.reserve('c', T))).toBe('global_cap');
    expect(db.counters.get('USER#c#DAY#2026-12-07')?.count).toBe(0);
  });
  it('refunds a turn', async () => {
    const { q, db } = setup();
    const r = await q.reserve('u', T);
    await q.refund(r);
    expect(db.counters.get('GLOBAL#2026-12-07')?.count).toBe(0);
  });
  it('allows one request in flight per user', async () => {
    const { q } = setup();
    await q.acquireLock('u', T);
    expect(await kind(q.acquireLock('u', T))).toBe('in_flight');
    await q.releaseLock('u', T);
    await q.acquireLock('u', T);
  });
});
