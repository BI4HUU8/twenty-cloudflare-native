# Provider configuration

The Worker reports provider readiness at `/_status`. This deployment profile allows Cloudflare Access signing-key retrieval but
disables all other application egress, including third-party providers and
outbound email.

## Live Cloudflare-native providers

- AI: Workers AI binding `AI`; server model `AI_MODEL`.
- SSO boundary: Cloudflare Access using `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`.

## Email

Cloudflare Email Service bindings are not configured. CRM email, password
reset email, and operational alert email return or record an explicit disabled
state and do not send messages.

## Webhooks

Required secrets:

- `WEBHOOK_TOKEN`: shared secret registered by the external Twenty sender.
- `OUTBOUND_WEBHOOK_SECRET`: HMAC secret for the in-process receiver.

`POST /_ops/webhooks/self-test` registers that receiver for one workspace and
queues a signed round trip; it requires an authenticated workspace owner/admin
session or a workspace-scoped admin API key.
The receiver validates `OUTBOUND_WEBHOOK_SECRET`, stores a deduplicated receipt,
and never republishes the event (preventing a webhook loop). Only the exact
same-origin `/webhooks/receiver` URL is accepted. Other destinations are
rejected and already queued external deliveries are marked dead without a
network request.

## Calendar and mailbox integrations

Google and Microsoft OAuth, account connection, token refresh, and
synchronization return `EGRESS_DISABLED`. Existing credentials can be removed
locally with `POST /api/integrations/{accountId}/disconnect`; disconnect does
not send a remote token-revocation request.

## Billing

Billing intentionally remains disabled. Activation requires an authoritative
processor registration, product/price identifiers, a restricted API secret, and
a signed webhook secret. Checkout, portal, entitlements, refunds, and
reconciliation must use processor state rather than client input.

The absent names are `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`;
`BILLING_PROVIDER_ENABLED` must remain unset/false until real checkout, portal,
signed event reconciliation, refunds, and entitlement tests pass. No billing
mutation may report success while this gate is closed.

No secret value belongs in this repository, frontend assets, logs, or D1 export
artifacts. Provision production secrets with `wrangler secret put` or Cloudflare
Secrets Store.
