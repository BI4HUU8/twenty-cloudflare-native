import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleProviderIntegrationApi } from '../src/provider-integrations';
import type { Env } from '../src/types';

const workspace = 'provider-workspace';
const userId = '11111111-1111-4111-8111-111111111111';
const subject = `user:${userId}`;
const session = 'provider-session';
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
  env = {
    ACCESS_REQUIRED: 'true',
    SERVER_URL: 'https://crm.example.test',
    CRM_DB: {
      prepare,
      batch: async (statements: { run: () => Promise<unknown> }[]) => {
        db.exec('BEGIN');
        try {
          const result = [];
          for (const statement of statements) result.push(await statement.run());
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  } as unknown as Env;
  db.prepare('INSERT INTO workspaces VALUES (?,?,?)').run(workspace, 'Provider', now);
  db.prepare('INSERT INTO native_users (id,email,password_hash,password_salt,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run(userId, 'owner@example.test', 'x', 'x', now, now);
  db.prepare("INSERT INTO workspace_members VALUES (?,?,'owner','active',?)")
    .run(workspace, subject, now);
  db.prepare('INSERT INTO native_sessions VALUES (?,?,?,?,?,?,NULL)')
    .run(session, workspace, subject, now, now, '2099-01-01T00:00:00.000Z');
});

afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

const request = (path: string, method = 'GET') =>
  new Request(`https://crm.example.test${path}`, {
    method,
    headers: {
      cookie: `twenty_session=${session}`,
      'x-workspace-id': workspace,
    },
  });

it('rejects provider OAuth routes without making outbound requests', async () => {
  const providerFetch = vi.fn();
  vi.stubGlobal('fetch', providerFetch);
  const started = (await handleProviderIntegrationApi(
    request('/api/integrations/oauth/google/start', 'POST'),
    env,
  ))!;
  expect(started.status).toBe(503);
  expect(await started.json()).toMatchObject({ code: 'EGRESS_DISABLED' });

  const callback = (await handleProviderIntegrationApi(
    request('/api/integrations/oauth/google/callback?state=state&code=code'),
    env,
  ))!;
  expect(callback.status).toBe(503);
  expect(providerFetch).not.toHaveBeenCalled();
  expect(db.prepare('SELECT COUNT(*) AS count FROM provider_oauth_states').get())
    .toEqual({ count: 0 });
});

it('denies provider configuration to standard members', async () => {
  db.prepare("UPDATE workspace_members SET role='member' WHERE workspace_id=? AND identity_subject=?")
    .run(workspace, subject);
  const response = (await handleProviderIntegrationApi(
    request('/api/integrations/oauth/google/start', 'POST'),
    env,
  ))!;
  expect(response.status).toBe(403);
  expect(db.prepare('SELECT COUNT(*) AS count FROM provider_oauth_states').get())
    .toEqual({ count: 0 });
});

it('disconnects locally without attempting remote token revocation', async () => {
  db.prepare('INSERT INTO integration_accounts VALUES (?,?,?,?,?,?,?,?)')
    .run('account', workspace, 'google', 'Google', 'connected', '{}', now, now);
  const providerFetch = vi.fn();
  vi.stubGlobal('fetch', providerFetch);
  const response = (await handleProviderIntegrationApi(
    request('/api/integrations/account/disconnect', 'POST'),
    env,
  ))!;
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    data: {
      status: 'disconnected',
      remoteRevocation: 'not-requested-network-disabled',
    },
  });
  expect(db.prepare('SELECT status FROM integration_accounts WHERE id=?').get('account'))
    .toEqual({ status: 'disconnected' });
  expect(providerFetch).not.toHaveBeenCalled();
});
