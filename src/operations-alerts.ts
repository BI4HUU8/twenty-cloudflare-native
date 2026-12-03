import type { Env } from "./types";

const JOB_AGE_THRESHOLD_MS = 5 * 60_000;
const DLQ_AGE_THRESHOLD_MS = 10 * 60_000;

export interface OperationsAlert {
  code: string;
  severity: "high" | "critical";
  message: string;
}

function ageMs(timestamp: Date | undefined, now: number): number {
  return timestamp ? Math.max(0, now - timestamp.getTime()) : 0;
}

export function evaluateOperationsAlerts(
  input: {
    jobs: QueueMetrics;
    dlq: QueueMetrics;
    executorReady: boolean;
  },
  now = Date.now(),
): OperationsAlert[] {
  const alerts: OperationsAlert[] = [];
  const jobAge = ageMs(input.jobs.oldestMessageTimestamp, now);
  const dlqAge = ageMs(input.dlq.oldestMessageTimestamp, now);
  if (!input.executorReady)
    alerts.push({
      code: "executor-not-ready",
      severity: "critical",
      message: "Twenty job executor health endpoint is unavailable.",
    });
  if (jobAge > JOB_AGE_THRESHOLD_MS)
    alerts.push({
      code: "job-queue-age",
      severity: "high",
      message: `Oldest job queue message is ${Math.ceil(jobAge / 60_000)} minutes old.`,
    });
  if (dlqAge > DLQ_AGE_THRESHOLD_MS)
    alerts.push({
      code: "dlq-age",
      severity: "critical",
      message: `Oldest DLQ message is ${Math.ceil(dlqAge / 60_000)} minutes old.`,
    });
  return alerts;
}

export async function runOperationsAlertCheck(
  env: Env,
  now = Date.now(),
): Promise<{ alerts: OperationsAlert[]; emailSent: boolean }> {
  const [jobs, dlq] = await Promise.all([
    env.JOBS_QUEUE.metrics(),
    env.JOBS_DLQ.metrics(),
  ]);
  const alerts = evaluateOperationsAlerts(
    { jobs, dlq, executorReady: true },
    now,
  );
  return { alerts, emailSent: false };
}
