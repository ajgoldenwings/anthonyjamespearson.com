import { AdminDeleteUserCommand, UserNotFoundException } from '@aws-sdk/client-cognito-identity-provider';
import { BatchWriteItemCommand, QueryCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { describe, expect, it, vi } from 'vitest';
import { handle, type Deps, type HttpEvent } from '../src/handler';

const SUB = '11111111-2222-3333-4444-555555555555';
const ev = (over: Partial<HttpEvent> = {}, claims: Record<string, unknown> | undefined = { sub: SUB, username: 'u-name' }): HttpEvent => ({
  body: JSON.stringify({ confirm: 'DELETE' }),
  requestContext: { authorizer: { jwt: { claims } } },
  ...over,
});
const k = (pk: string, sk?: string) => ({ pk: { S: pk }, ...(sk ? { sk: { S: sk } } : {}) });

function setup(opts: { pages?: number; failBatchOn?: string; unprocessedOnce?: boolean; cognitoError?: Error } = {}) {
  const order: string[] = [];
  let unprocessed = opts.unprocessedOnce ?? false;
  const db = {
    send: vi.fn(async (cmd: unknown): Promise<any> => {
      if (cmd instanceof QueryCommand) {
        const page = cmd.input.ExclusiveStartKey ? 2 : 1;
        const more = (opts.pages ?? 1) >= 2 && page === 1;
        return { Items: [k(`USER#${SUB}`, `s${page}a`), k(`USER#${SUB}`, `s${page}b`)], LastEvaluatedKey: more ? k('x', 'y') : undefined };
      }
      if (cmd instanceof ScanCommand) return { Items: [k(`LOCK#${SUB}`), k(`USER#${SUB}#DAY#2026-01-01`)] };
      if (cmd instanceof BatchWriteItemCommand) {
        const table = Object.keys(cmd.input.RequestItems!)[0]!;
        if (table === opts.failBatchOn) throw new Error('boom');
        if (unprocessed) {
          unprocessed = false;
          return { UnprocessedItems: cmd.input.RequestItems };
        }
        order.push(`del:${table}`);
        return {};
      }
      throw new Error('unexpected');
    }),
  };
  const cognito = {
    send: vi.fn(async (cmd: unknown): Promise<any> => {
      if (cmd instanceof AdminDeleteUserCommand) {
        order.push('user');
        if (opts.cognitoError) throw opts.cognitoError;
      }
      return {};
    }),
  };
  const deps: Deps = { db, cognito, transcriptsTable: 'T', countersTable: 'C', userPoolId: 'pool', sleep: async () => {} };
  return { deps, db, cognito, order };
}

describe('DELETE /account', () => {
  it('deletes transcripts across pages, then counters, then the user; 204', async () => {
    const { deps, order, cognito } = setup({ pages: 2 });
    const r = await handle(ev(), deps);
    expect(r.statusCode).toBe(204);
    expect(order).toEqual(['del:T', 'del:T', 'del:C', 'user']);
    expect((cognito.send.mock.calls[0]![0] as AdminDeleteUserCommand).input).toEqual({ UserPoolId: 'pool', Username: 'u-name' });
  });

  it('takes the user from claims, never the body', async () => {
    const { deps, cognito, db } = setup();
    await handle(ev({ body: JSON.stringify({ confirm: 'DELETE', sub: 'other', username: 'victim' }) }), deps);
    expect((cognito.send.mock.calls[0]![0] as AdminDeleteUserCommand).input.Username).toBe('u-name');
    const q = db.send.mock.calls.map((c) => c[0]).find((c) => c instanceof QueryCommand) as QueryCommand;
    expect(q.input.ExpressionAttributeValues).toEqual({ ':pk': { S: `USER#${SUB}` } });
  });

  it('falls back to cognito:username', async () => {
    const { deps, cognito } = setup();
    await handle(ev({}, { sub: SUB, 'cognito:username': 'cu' }), deps);
    expect((cognito.send.mock.calls[0]![0] as AdminDeleteUserCommand).input.Username).toBe('cu');
  });

  it.each([undefined, '', '{}', '{"confirm":"delete"}', '{"confirm":true}', 'not json', 'null'])('rejects body %s with 400 and deletes nothing', async (body) => {
    const { deps, db, cognito } = setup();
    const r = await handle(ev({ body }), deps);
    expect(r.statusCode).toBe(400);
    expect(db.send).not.toHaveBeenCalled();
    expect(cognito.send).not.toHaveBeenCalled();
  });

  it('401 without usable claims', async () => {
    const { deps, db } = setup();
    expect((await handle(ev({ requestContext: {} }), deps)).statusCode).toBe(401);
    expect((await handle(ev({}, { sub: SUB }), deps)).statusCode).toBe(401);
    expect(db.send).not.toHaveBeenCalled();
  });

  it('does not delete the user when a data step fails; 500', async () => {
    for (const failBatchOn of ['T', 'C']) {
      const { deps, cognito } = setup({ failBatchOn });
      expect((await handle(ev(), deps)).statusCode).toBe(500);
      expect(cognito.send).not.toHaveBeenCalled();
    }
  });

  it('retries unprocessed items', async () => {
    const { deps, order } = setup({ unprocessedOnce: true });
    expect((await handle(ev(), deps)).statusCode).toBe(204);
    expect(order.filter((o) => o === 'del:T')).toHaveLength(1);
  });

  it('is idempotent when there is no data and the user is already gone', async () => {
    const { deps, db } = setup({ cognitoError: new UserNotFoundException({ message: 'gone', $metadata: {} }) });
    db.send.mockImplementation(async () => ({ Items: [] }));
    expect((await handle(ev(), deps)).statusCode).toBe(204);
  });

  it('500 on other Cognito errors', async () => {
    const { deps } = setup({ cognitoError: new Error('denied') });
    expect((await handle(ev(), deps)).statusCode).toBe(500);
  });
});
