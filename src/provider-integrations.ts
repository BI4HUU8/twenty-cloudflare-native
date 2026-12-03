import { accessIdentityForRequest } from './access';
import type { Env } from './types';

type Member = { workspaceId: string; role: string; subject: string };

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const admin = (role: string) => role === 'owner' || role === 'admin';
const disabled = () =>
  json(
    {
      error: 'External provider integrations are disabled by network policy',
      code: 'EGRESS_DISABLED',
    },
    503,
  );

async function membership(
  request: Request,
  env: Env,
  workspaceId?: string,
): Promise<Member | Response> {
  const actor = await accessIdentityForRequest(request, env);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  const selected =
    workspaceId ?? request.headers.get('x-workspace-id') ?? '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(selected))
    return json({ error: 'x-workspace-id is required' }, 400);
  const row =
    actor.authenticationType === 'api-key'
      ? actor.workspaceId === selected && actor.workspaceRole
        ? { role: actor.workspaceRole }
        : null
      : await env.CRM_DB!.prepare(
          "SELECT COALESCE('custom:'||ra.role_id,m.role) AS role FROM workspace_members m LEFT JOIN role_assignments ra ON ra.workspace_id=m.workspace_id AND ra.identity_subject=m.identity_subject WHERE m.workspace_id=? AND m.identity_subject=? AND m.status='active'",
        )
          .bind(selected, actor.subject)
          .first<{ role: string }>();
  if (!row) return json({ error: 'workspace access denied' }, 403);
  return {
    workspaceId: selected,
    role: String(row.role),
    subject: actor.subject,
  };
}

export async function handleProviderIntegrationApi(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith('/api/integrations')) return null;
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
    request.headers.get('origin') &&
    request.headers.get('origin') !== url.origin
  )
    return json({ error: 'cross-origin request denied' }, 403);

  const member = await membership(request, env);
  if (member instanceof Response) return member;

  if (
    /^\/api\/integrations\/oauth\/(google|microsoft)\/(start|callback)$/.test(
      path,
    )
  ) {
    if (!admin(member.role)) return json({ error: 'admin access required' }, 403);
    return disabled();
  }

  if (path === '/api/integrations' && request.method === 'GET') {
    const rows = await env.CRM_DB!.prepare(
      'SELECT id,account_type as provider,name,status,created_at as createdAt,updated_at as updatedAt FROM integration_accounts WHERE workspace_id=? ORDER BY updated_at DESC',
    )
      .bind(member.workspaceId)
      .all();
    return json({ data: rows.results });
  }

  const match = path.match(
    /^\/api\/integrations\/([A-Za-z0-9_-]{1,128})\/(sync|disconnect)$/,
  );
  if (!match) return json({ error: 'not found' }, 404);
  if (!admin(member.role))
    return json({ error: 'admin access required' }, 403);

  const account = await env.CRM_DB!.prepare(
    'SELECT id,status FROM integration_accounts WHERE id=? AND workspace_id=?',
  )
    .bind(match[1], member.workspaceId)
    .first<{ id: string; status: string }>();
  if (!account)
    return json({ error: 'integration account not found' }, 404);

  if (match[2] === 'sync') {
    if (request.method !== 'POST')
      return json({ error: 'method not allowed' }, 405);
    return disabled();
  }

  if (request.method !== 'POST')
    return json({ error: 'method not allowed' }, 405);
  const disconnectedAt = new Date().toISOString();
  await env.CRM_DB!.batch([
    env.CRM_DB!.prepare(
      'DELETE FROM integration_credentials WHERE account_id=? AND workspace_id=?',
    ).bind(account.id, member.workspaceId),
    env.CRM_DB!.prepare(
      "UPDATE integration_accounts SET status='disconnected',config_json='{}',updated_at=? WHERE id=? AND workspace_id=?",
    ).bind(disconnectedAt, account.id, member.workspaceId),
    env.CRM_DB!.prepare(
      'INSERT INTO crm_audit_events (id,workspace_id,actor_subject,action,object_type,object_id,request_id,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    ).bind(
      crypto.randomUUID(),
      member.workspaceId,
      member.subject,
      'disconnect',
      'integration_account',
      account.id,
      request.headers.get('cf-ray') ?? crypto.randomUUID(),
      JSON.stringify({ remoteRevocation: 'not-requested-network-disabled' }),
      disconnectedAt,
    ),
  ]);
  return json({
    data: {
      id: account.id,
      status: 'disconnected',
      remoteRevocation: 'not-requested-network-disabled',
    },
  });
}
