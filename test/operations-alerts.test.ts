import { describe, expect, it } from "vitest";

import {
  evaluateOperationsAlerts,
  runOperationsAlertCheck,
} from "../src/operations-alerts";
import type { Env } from "../src/types";

function metrics(oldest?: string): QueueMetrics {
  return {
    backlogCount: oldest ? 1 : 0,
    backlogBytes: oldest ? 100 : 0,
    oldestMessageTimestamp: oldest ? new Date(oldest) : undefined,
  };
}

describe("operations alerting", () => {
  it("evaluates executor, job age, and DLQ age independently", () => {
    const alerts = evaluateOperationsAlerts(
      {
        jobs: metrics("2026-07-25T00:00:00.000Z"),
        dlq: metrics("2026-07-24T23:50:00.000Z"),
        executorReady: false,
      },
      new Date("2026-07-25T00:11:00.000Z").getTime(),
    );
    expect(alerts.map(({ code }) => code).sort()).toEqual([
      "dlq-age",
      "executor-not-ready",
      "job-queue-age",
    ]);
  });

  it("reports operational alerts without outbound email", async () => {
    const env = {
      INTERNAL_SERVICE_TOKEN: "internal",
      JOBS_QUEUE: {
        metrics: async () => metrics("2026-07-25T00:00:00.000Z"),
      },
      JOBS_DLQ: { metrics: async () => metrics() },
    } as unknown as Env;
    const now = new Date("2026-07-25T00:06:00.000Z").getTime();

    const result = await runOperationsAlertCheck(env, now);
    expect(result.alerts.map(({ code }) => code)).toEqual(["job-queue-age"]);
    expect(result.emailSent).toBe(false);
  });
});
