import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("security configuration", () => {
  const production = readFileSync(resolve("wrangler.jsonc"), "utf8");
  const canary = readFileSync(resolve("wrangler.canary.jsonc"), "utf8");
  const staging = readFileSync(resolve("wrangler.staging.jsonc"), "utf8");
  const probes = [
    "wrangler.g9-probe.jsonc",
    "wrangler.staging-probe.jsonc",
  ].map((file) => readFileSync(resolve(file), "utf8"));
  const probe = readFileSync(resolve("src/g9-access-probe.ts"), "utf8");
  const supplyChain = readFileSync(
    resolve(".github/workflows/supply-chain.yml"),
    "utf8",
  );
  const packageJson = JSON.parse(readFileSync(resolve("package.json"), "utf8"));

  it("requires Access JWT validation on the isolated operations plane", () => {
    expect(canary).toContain('"ACCESS_REQUIRED": "true"');
    expect(canary).toContain(
      '"ACCESS_TEAM_DOMAIN": "https://rikitrader.cloudflareaccess.com"',
    );
    expect(canary).toContain('"ACCESS_AUD":');
  });

  it("rate limits operations separately from public CRM traffic", () => {
    for (const config of [production, canary, staging]) {
      expect(config).toContain('"name": "OPS_RATE_LIMITER"');
      expect(config).toContain('"limit": 60');
      expect(config).toContain('"period": 60');
    }
  });

  it("keeps bearer credentials out of plaintext vars", () => {
    for (const config of [production, canary, staging]) {
      expect(config).not.toMatch(
        /"(?:OPS|CANARY|BACKUP|WEBHOOK|INTERNAL_SERVICE)_TOKEN"\s*:/,
      );
    }
  });

  it("disables public Worker URLs so Cloudflare Access cannot be bypassed", () => {
    for (const config of [
      production,
      readFileSync(resolve("wrangler.example.jsonc"), "utf8"),
      canary,
      staging,
      ...probes,
    ]) {
      expect(config).toContain('"workers_dev": false');
      expect(config).toContain('"preview_urls": false');
    }
  });

  it("disables cross-Worker network probes", () => {
    expect(probe).toContain("external network probes are disabled");
    expect(probe).not.toMatch(/(?:await|return)\s+fetch\(/);
  });

  it("disables automated dependency update and scheduled audit workflows", () => {
    expect(existsSync(resolve(".github/dependabot.yml"))).toBe(false);
    expect(supplyChain).not.toContain("schedule:");
    expect(supplyChain).toContain("pull_request:");
    expect(supplyChain).toContain("workflow_dispatch:");
  });

  it("pins the websocket dependency above the audited vulnerable range", () => {
    expect(packageJson.overrides.ws).toBe("^8.23.0");
  });

  it("keeps production-topology staging Redis-free and resource-isolated", () => {
    expect(staging).toContain('"name": "twenty-crm-enterprise-staging"');
    expect(staging).toContain('"class_name": "TwentyServer"');
    expect(staging).toContain('"class_name": "TwentyWorker"');
    expect(staging).not.toContain('"class_name": "TwentyContainer"');
    expect(staging).toContain('"binding": "HYPERDRIVE"');
    expect(staging).toContain('"REDIS_BACKEND": "cloudflare"');
    expect(staging).not.toContain("REDIS_URL");
    expect(staging).toContain("twenty-ops-enterprise-staging");
    expect(staging).toContain("twenty-storage-enterprise-staging");
    expect(staging).toContain("twenty-jobs-enterprise-staging");
    expect(staging).not.toContain('"database_name": "twenty-ops"');
    expect(staging).not.toContain('"bucket_name": "twenty-storage"');
    expect(staging).not.toContain('"queue": "twenty-jobs"');
  });

  it("keeps production free of external database and container resources", () => {
    expect(production).not.toContain('"class_name": "TwentyContainer"');
    expect(production).not.toContain('"class_name": "TwentyServer"');
    expect(production).not.toContain('"class_name": "TwentyWorker"');
    expect(production).not.toContain('"class_name": "TwentyBackup"');
    expect(production).toContain('"D1_NATIVE_MODE": "true"');
    expect(production).not.toContain('"containers"');
  });


  it("cannot bypass enterprise gates through the local production deploy script", () => {
    expect(packageJson.scripts.deploy).toContain("readiness:check");
    expect(packageJson.scripts.deploy).toContain("security:production:check");
  });

  it("requires pre-cutover gates without circularly requiring G13", () => {
    const cutover = readFileSync(
      resolve("scripts/run-production-cutover.mjs"),
      "utf8",
    );
    expect(cutover).toContain('"--through"');
    expect(cutover).toContain('"G12"');
  });

  it("ships the starter cost guard in CI", () => {
    expect(packageJson.scripts["cost:starter:check"]).toBe(
      "node scripts/check-starter-cost-config.mjs",
    );
    const workflow = readFileSync(resolve(".github/workflows/deploy.yml"), "utf8");
    expect(workflow).toContain("npm run cost:starter:check");
  });

  it("removes all outbound email bindings from deployment configurations", () => {
    for (const config of [
      production,
      readFileSync(resolve("wrangler.example.jsonc"), "utf8"),
      canary,
      staging,
    ]) {
      expect(config).not.toContain('"send_email"');
      expect(config).not.toMatch(/CRM_EMAIL|OPS_ALERT_EMAIL/);
    }
  });
});
