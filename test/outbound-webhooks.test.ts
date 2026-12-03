import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  executeWebhookDelivery,
  validateWebhookDestination,
} from '../src/outbound-webhooks';
import type { CloudflareTwentyJob, Env } from '../src/types';

let db: DatabaseSync;
let env: Env;
const workspace = 'webhook-workspace';
const now = '2026-09-17T12:00:00.000Z';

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
    CRM_DB: { prepare },
    SERVER_URL: 'https://crm.example.test',
    OUTBOUND_WEBHOOK_SECRET: 'test-secret',
  } as unknown as Env;
  db.prepare('INSERT INTO workspaces VALUES (?,?,?)')
    .run(workspace, 'Webhook', now);
  db.prepare('INSERT INTO native_webhooks VALUES (?,?,?,?,?,?,?,?)')
    .run('hook', workspace, 'Hook', 'https://hooks.example.test/twenty', '["crm.create"]', 1, now, now);
  db.prepare("INSERT INTO webhook_deliveries (id,webhook_id,workspace_id,event_id,event_type,status,created_at,updated_at) VALUES ('delivery','hook',?,'event','crm.create','queued',?,?)")
    .run(workspace, now, now);
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

const job: CloudflareTwentyJob = {
  schemaVersion: 1,
  id: 'delivery',
  queueName: 'twenty-jobs',
  jobName: 'webhook.deliver',
  data: { deliveryId: 'delivery', workspaceId: workspace },
  createdAt: now,
  retryLimit: 8,
  priority: 0,
};

it('allows only the same-origin internal receiver URL', () => {
  expect(
    validateWebhookDestination(
      'https://crm.example.test/webhooks/receiver',
      env,
    )?.pathname,
  ).toBe('/webhooks/receiver');
  expect(
    validateWebhookDestination('https://hooks.example.test/twenty', env),
  ).toBeNull();
  expect(
    validateWebhookDestination(
      'https://crm.example.test/webhooks/receiver?next=https://evil.example',
      env,
    ),
  ).toBeNull();
  expect(
    validateWebhookDestination(
      'https://user@crm.example.test/webhooks/receiver',
      env,
    ),
  ).toBeNull();
});

it('marks pre-existing external deliveries dead without making a request', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const response = await executeWebhookDelivery(job, env);
  expect(response.status).toBe(204);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(
    db.prepare('SELECT status,last_error FROM webhook_deliveries WHERE id=?')
      .get('delivery'),
  ).toEqual({
    status: 'dead',
    last_error: 'external delivery disabled by network policy',
  });
});
