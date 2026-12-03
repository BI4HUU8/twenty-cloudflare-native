import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { executeProviderSync } from '../src/provider-sync';
import type { Env } from '../src/types';

const workspace = 'provider-sync-workspace';
const account = 'provider-sync-account';
const now = '2026-09-17T00:00:00.000Z';
let db: DatabaseSync;
let env: Env;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  }
  const prepare = (sql: string) => ({
    bind: (...values: unknown[]) => {
      const statement = db.prepare(sql);
      return {
        first: async () => statement.get(...values as never[]) ?? null,
        all: async () => ({ results: statement.all(...values as never[]) }),
        run: async () => ({ success: true, meta: statement.run(...values as never[]) }),
      };
    },
  });
  env = { CRM_DB: { prepare } } as unknown as Env;
  db.prepare('INSERT INTO workspaces VALUES (?,?,?)').run(workspace, 'Provider sync', now);
  db.prepare('INSERT INTO integration_accounts VALUES (?,?,?,?,?,?,?,?)')
    .run(account, workspace, 'google', 'Provider Owner', 'connected', '{}', now, now);
  db.prepare('INSERT INTO integration_sync_state (account_id,workspace_id,updated_at) VALUES (?,?,?)')
    .run(account, workspace, now);
});

afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

it('permanently disables provider sync without making outbound requests', async () => {
  const providerFetch = vi.fn();
  vi.stubGlobal('fetch', providerFetch);
  const response = await executeProviderSync({
    schemaVersion: 1,
    id: 'provider-job',
    queueName: 'twenty-jobs',
    jobName: 'provider.sync',
    data: { workspaceId: workspace, accountId: account },
    createdAt: now,
    retryLimit: 5,
    priority: 0,
  }, env);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain('disabled by network policy');
  expect(providerFetch).not.toHaveBeenCalled();
  expect(db.prepare('SELECT last_error_code FROM integration_sync_state WHERE account_id=?').get(account))
    .toEqual({ last_error_code: 'egress_disabled' });
});
