import type { Env } from "./types";

const encoder = new TextEncoder();
async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Password-reset delivery is disabled by the no-egress policy.
 */
export async function requestPasswordReset(
  _request: Request,
  env: Env,
  email: string,
): Promise<Response> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    return Response.json({ errors: [{ message: "valid email is required" }] }, { status: 400 });
  }
  return Response.json(
    {
      errors: [{
        message: "password reset email is disabled by network policy",
        extensions: { code: "EGRESS_DISABLED" },
      }],
    },
    { status: 503 },
  );
}

export async function validatePasswordReset(env: Env, token: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) {
    return Response.json({ data: { validatePasswordResetToken: null } });
  }
  const tokenHash = await digest(token);
  const row = await env.CRM_DB!.prepare(
    "SELECT r.id, u.email, u.password_hash as passwordHash FROM native_password_resets r JOIN native_users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > ? LIMIT 1",
  ).bind(tokenHash, new Date().toISOString()).first<{ id: string; email: string; passwordHash: string }>();
  return Response.json({
    data: {
      validatePasswordResetToken: row
        ? { id: row.id, email: row.email, hasPassword: Boolean(row.passwordHash) }
        : null,
    },
  });
}
