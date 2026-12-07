import { createHash, randomBytes } from "node:crypto"
import { accessForIdentity } from "@/lib/access"
import { db } from "@/lib/db"
import { toEntitlement, type Entitlement } from "@/lib/entitlement"

export function randomSecret() {
  return randomBytes(32).toString("base64url")
}

export function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex")
}

export async function entitlementForEmail(email: string): Promise<Entitlement | null> {
  const sql = db()
  const rows = await sql`
    SELECT period_kind, starts_at, ends_at, unlimited, credit_limit, credit_used
    FROM control_entitlements WHERE email = ${email} LIMIT 1
  `
  const row = rows[0]
  return row ? toEntitlement(row) : null
}

// One credit is one model request in the initial product plan. The conditional
// update is atomic, so concurrent requests cannot overdraw the allowance.
export async function consumeCredit(email: string, userId: string): Promise<Entitlement | null> {
  const sql = db()
  const rows = await sql`
    UPDATE control_entitlements e
    SET credit_used = e.credit_used + 1, updated_at = now()
    WHERE e.email = ${email} AND e.starts_at <= now() AND e.ends_at > now()
      AND (e.unlimited OR e.credit_used < e.credit_limit)
      AND EXISTS (
        SELECT 1 FROM control_allowed_users a
        JOIN neon_auth."user" u ON u.id = a.auth_user_id
        WHERE a.email = e.email AND a.enabled = true
          AND a.auth_user_id = ${userId}::uuid
          AND u."emailVerified" = true AND lower(u.email) = a.email
      )
    RETURNING e.period_kind, e.starts_at, e.ends_at, e.unlimited, e.credit_limit, e.credit_used
  `
  return rows[0] ? toEntitlement(rows[0]) : null
}

export async function refundCredit(email: string, startsAt: string, endsAt: string) {
  const sql = db()
  const rows = await sql`
    UPDATE control_entitlements
    SET credit_used = credit_used - 1, updated_at = now()
    WHERE email = ${email} AND starts_at = ${startsAt}::timestamptz
      AND ends_at = ${endsAt}::timestamptz AND credit_used > 0
    RETURNING email
  `
  return rows.length === 1
}

export async function authenticateCliBearer(authorization: string | null) {
  const token = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i)?.[1]
  if (!token) return { status: 401 as const, access: null, entitlement: null }
  const sql = db()
  const rows = await sql`
    SELECT t.user_id::text AS id, u.email, u."emailVerified" AS verified
    FROM control_cli_tokens t
    JOIN neon_auth."user" u ON u.id = t.user_id
    WHERE t.token_hash = ${hashSecret(token)}
      AND t.auth_method = 'email_otp'
      AND t.revoked_at IS NULL AND t.expires_at > now()
      AND t.expires_at <= t.created_at + interval '2 hours'
    LIMIT 1
  `
  const row = rows[0]
  if (!row || typeof row.id !== "string" || typeof row.email !== "string") {
    return { status: 401 as const, access: null, entitlement: null }
  }
  const access = await accessForIdentity({ id: row.id, email: row.email, emailVerified: row.verified === true })
  if (!access) return { status: 403 as const, access: null, entitlement: null }
  return { status: 200 as const, access, entitlement: await entitlementForEmail(access.user.email) }
}
