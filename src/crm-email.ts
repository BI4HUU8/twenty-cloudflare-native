import type { CloudflareTwentyJob, Env } from "./types";

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function executeEmailDelivery(
  job: CloudflareTwentyJob,
  env: Env,
): Promise<Response> {
  const data = object(job.data);
  const id = String(data.deliveryId ?? job.id);
  const workspaceId = String(data.workspaceId ?? "");
  if (!id || !workspaceId) return new Response("invalid email job", { status: 409 });

  await env.CRM_DB!.prepare(
    "UPDATE email_deliveries SET status='dead',last_error=?,updated_at=? WHERE id=? AND workspace_id=? AND status NOT IN ('sent','dead')",
  )
    .bind(
      "outbound email disabled by network policy",
      new Date().toISOString(),
      id,
      workspaceId,
    )
    .run();
  return new Response(null, { status: 204 });
}
