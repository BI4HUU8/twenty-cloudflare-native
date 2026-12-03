import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { executeEmailDelivery } from "../src/crm-email";
import type { CloudflareTwentyJob, Env } from "../src/types";

let db: DatabaseSync;
let env: Env;
const workspace = "email-workspace";
const now = "2026-09-17T12:00:00.000Z";

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of readdirSync(new URL("../migrations/", import.meta.url))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    db.exec(
      readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"),
    );
  }
  const prepare = (sql: string) => ({
    bind(...values: unknown[]) {
      const statement = db.prepare(sql);
      return {
        first: async () => statement.get(...(values as never[])) ?? null,
        all: async () => ({ results: statement.all(...(values as never[])) }),
        run: async () => ({
          success: true,
          meta: statement.run(...(values as never[])),
        }),
      };
    },
  });
  env = { CRM_DB: { prepare } } as unknown as Env;
  db.prepare("INSERT INTO workspaces VALUES (?,?,?)").run(
    workspace,
    "Email",
    now,
  );
  db.prepare(
    "INSERT INTO email_deliveries (id,workspace_id,actor_subject,recipient_json,subject,body_html,status,created_at,updated_at) VALUES ('mail',?,'user:owner',?,'Hello','<p>Welcome</p>','queued',?,?)",
  ).run(
    workspace,
    JSON.stringify({ to: ["member@example.test"], cc: [], bcc: [] }),
    now,
    now,
  );
});

afterEach(() => db.close());

it("marks queued email jobs dead without attempting external delivery", async () => {
  const job: CloudflareTwentyJob = {
    schemaVersion: 1,
    id: "mail",
    queueName: "twenty-jobs",
    jobName: "email.send",
    data: { deliveryId: "mail", workspaceId: workspace },
    createdAt: now,
    retryLimit: 5,
    priority: 0,
  };
  expect((await executeEmailDelivery(job, env)).status).toBe(204);
  expect(
    db
      .prepare("SELECT status,last_error FROM email_deliveries WHERE id=?")
      .get("mail"),
  ).toEqual({
    status: "dead",
    last_error: "outbound email disabled by network policy",
  });
});
