import type { CloudflareTwentyJob, Env } from './types';

export async function executeProviderSync(
  job: CloudflareTwentyJob,
  env: Env,
): Promise<Response> {
  const data =
    job.data && typeof job.data === 'object'
      ? (job.data as Record<string, unknown>)
      : {};
  const workspaceId = String(data.workspaceId ?? '');
  const accountId = String(data.accountId ?? '');
  if (!workspaceId || !accountId)
    return new Response('invalid provider sync job', { status: 409 });

  await env.CRM_DB!.prepare(
    'UPDATE integration_sync_state SET last_error_code=?,updated_at=? WHERE account_id=? AND workspace_id=?',
  )
    .bind(
      'egress_disabled',
      new Date().toISOString(),
      accountId,
      workspaceId,
    )
    .run();
  return new Response(
    'external provider synchronization is disabled by network policy',
    { status: 409 },
  );
}
