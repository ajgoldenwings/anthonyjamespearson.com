import { ConditionalCheckFailedException, DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import type { Config } from './config';

export type QuotaFailure = 'in_flight' | 'burst' | 'user_quota' | 'global_cap';

/** Which per-user limit a `user_quota` rejection hit. */
export type QuotaScope = 'daily' | 'monthly';

export class QuotaError extends Error {
  constructor(public readonly kind: QuotaFailure, public readonly retryAfterSeconds = 60, public readonly scope?: QuotaScope) {
    super(kind);
  }
}

export interface Reservation {
  dailyRemaining: number;
  monthlyRemaining: number;
  /** Keys of the counters this turn incremented, for refunds. */
  counterKeys: string[];
}

const LOCK_SECONDS = 20; // Lambda timeout is 15 s
const pad = (n: number) => String(n).padStart(2, '0');

export function counterKeys(sub: string, now: Date) {
  const day = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
  const month = day.slice(0, 7);
  const minute = `${day}T${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`;
  return {
    lock: `LOCK#${sub}`,
    minute: `USER#${sub}#MIN#${minute}`,
    day: `USER#${sub}#DAY#${day}`,
    month: `USER#${sub}#MONTH#${month}`,
    global: `GLOBAL#${day}`,
  };
}

export class QuotaStore {
  constructor(private readonly db: DynamoDBClient, private readonly cfg: Config) {}

  /** Take the per-user in-flight lock (conditional UpdateItem, expires on its own). */
  async acquireLock(sub: string, now = new Date()): Promise<void> {
    const nowSec = Math.floor(now.getTime() / 1000);
    try {
      await this.db.send(new UpdateItemCommand({
        TableName: this.cfg.countersTable,
        Key: { pk: { S: counterKeys(sub, now).lock } },
        UpdateExpression: 'SET lockUntil = :until, expiresAt = :ttl',
        ConditionExpression: 'attribute_not_exists(lockUntil) OR lockUntil < :now',
        ExpressionAttributeValues: {
          ':until': { N: String(nowSec + LOCK_SECONDS) },
          ':now': { N: String(nowSec) },
          ':ttl': { N: String(nowSec + 3600) },
        },
      }));
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) throw new QuotaError('in_flight', 5);
      throw e;
    }
  }

  async releaseLock(sub: string, now = new Date()): Promise<void> {
    await this.db.send(new UpdateItemCommand({
      TableName: this.cfg.countersTable,
      Key: { pk: { S: counterKeys(sub, now).lock } },
      UpdateExpression: 'SET lockUntil = :zero',
      ExpressionAttributeValues: { ':zero': { N: '0' } },
    }));
  }

  /** Increment one counter if it is below max. Returns the new value, or undefined when at the cap. */
  private async bump(pk: string, max: number, ttlSeconds: number, now: Date): Promise<number | undefined> {
    try {
      const out = await this.db.send(new UpdateItemCommand({
        TableName: this.cfg.countersTable,
        Key: { pk: { S: pk } },
        UpdateExpression: 'SET #c = if_not_exists(#c, :zero) + :one, expiresAt = :ttl',
        ConditionExpression: 'attribute_not_exists(#c) OR #c < :max',
        ExpressionAttributeNames: { '#c': 'count' },
        ExpressionAttributeValues: {
          ':zero': { N: '0' },
          ':one': { N: '1' },
          ':max': { N: String(max) },
          ':ttl': { N: String(Math.floor(now.getTime() / 1000) + ttlSeconds) },
        },
        ReturnValues: 'UPDATED_NEW',
      }));
      return Number(out.Attributes?.count?.N);
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return undefined;
      throw e;
    }
  }

  private async drop(pk: string): Promise<void> {
    try {
      await this.db.send(new UpdateItemCommand({
        TableName: this.cfg.countersTable,
        Key: { pk: { S: pk } },
        UpdateExpression: 'SET #c = #c - :one',
        ConditionExpression: '#c > :zero',
        ExpressionAttributeNames: { '#c': 'count' },
        ExpressionAttributeValues: { ':one': { N: '1' }, ':zero': { N: '0' } },
      }));
    } catch (e) {
      if (!(e instanceof ConditionalCheckFailedException)) throw e;
    }
  }

  /**
   * Reserve one turn: minute, day, month (per user), then the global daily counter. Each step is a conditional
   * UpdateItem. If a later step fails, earlier increments are given back. Counters are not one transaction,
   * so a crash between steps can leak one count, which TTL clears; that errs toward the cap.
   */
  async reserve(sub: string, now = new Date()): Promise<Reservation> {
    const k = counterKeys(sub, now);
    const done: string[] = [];
    // Empty `done` first, so the outer catch cannot refund the same keys a second time (double refund).
    const giveBack = (): Promise<unknown> => Promise.allSettled(done.splice(0).map((pk) => this.drop(pk)));
    const fail = async (err: QuotaError): Promise<never> => {
      await giveBack();
      throw err;
    };
    const step = async (pk: string, max: number, ttl: number): Promise<number | undefined> => {
      const v = await this.bump(pk, max, ttl, now);
      if (v !== undefined) done.push(pk);
      return v;
    };
    try {
      if ((await step(k.minute, this.cfg.minuteUserCap, 600)) === undefined) await fail(new QuotaError('burst', 60 - now.getUTCSeconds()));
      const day = await step(k.day, this.cfg.dailyUserCap, 3 * 86400);
      if (day === undefined) await fail(new QuotaError('user_quota', secondsToUtcMidnight(now), 'daily'));
      const month = await step(k.month, this.cfg.monthlyUserCap, 40 * 86400);
      if (month === undefined) await fail(new QuotaError('user_quota', secondsToUtcMonthStart(now), 'monthly'));
      if ((await step(k.global, this.cfg.globalDailyCap, 3 * 86400)) === undefined) await fail(new QuotaError('global_cap', secondsToUtcMidnight(now)));
      return {
        dailyRemaining: this.cfg.dailyUserCap - day!,
        monthlyRemaining: this.cfg.monthlyUserCap - month!,
        counterKeys: done,
      };
    } catch (e) {
      if (!(e instanceof QuotaError)) await giveBack();
      throw e;
    }
  }

  /** A turn that fails at Bedrock gives its quota back (spec section 8). */
  async refund(r: Reservation): Promise<void> {
    await Promise.allSettled(r.counterKeys.map((pk) => this.drop(pk)));
  }
}

function secondsToUtcMidnight(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

function secondsToUtcMonthStart(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}
