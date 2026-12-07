import { createCipheriv, randomBytes } from "node:crypto"
import { activeCli, apiError } from "@/lib/cli-api"
import { db } from "@/lib/db"
import { encryptionKey } from "@/lib/openai-key"
import { validateSmtpTarget } from "@/lib/smtp-validation"

export const runtime = "nodejs"

function emailAddress(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254
}

function metadata(row: Record<string, unknown>) {
  return {
    configured: true as const,
    host: String(row.host),
    port: Number(row.port),
    secure: row.secure === true,
    username: String(row.username),
    fromEmail: String(row.from_email),
    enabled: row.enabled === true,
    updatedAt: new Date(row.updated_at as string).toISOString(),
  }
}

export async function GET(request: Request) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const sql = db()
  const rows = await sql`
    SELECT host, port, secure, username, from_email, enabled, updated_at
    FROM control_smtp_accounts WHERE user_id = ${session.access.user.id}::uuid LIMIT 1
  `
  return Response.json({ smtp: rows[0] ? metadata(rows[0]) : null }, { headers: { "Cache-Control": "no-store" } })
}

export async function PUT(request: Request) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) return apiError("Invalid SMTP settings", 400)
  const input = body as Record<string, unknown>
  const hostInput = input.host
  const port = input.port
  const secure = input.secure
  const username = input.username
  const fromEmail = input.fromEmail
  const password = input.password
  const enabled = input.enabled ?? true
  if (typeof hostInput !== "string" || typeof port !== "number" || !Number.isInteger(port) ||
    typeof secure !== "boolean" || typeof username !== "string" || typeof fromEmail !== "string" ||
    typeof enabled !== "boolean" || username.trim().length < 1 || username.length > 254 ||
    !emailAddress(fromEmail.trim().toLowerCase()) ||
    (password !== undefined && (typeof password !== "string" || password.length < 1 || password.length > 2048))) {
    return apiError("Invalid SMTP settings", 400)
  }
  let host: string
  try {
    host = await validateSmtpTarget(hostInput, port, secure)
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "Invalid SMTP host", 400)
  }
  const sql = db()
  const existing = await sql`
    SELECT ciphertext, nonce, auth_tag FROM control_smtp_accounts
    WHERE user_id = ${session.access.user.id}::uuid LIMIT 1
  `
  if (!password && !existing.length) return apiError("Password is required for first setup", 400)
  const nonce = password ? randomBytes(12) : Buffer.from(existing[0].nonce as string, "base64")
  const cipher = password ? createCipheriv("aes-256-gcm", encryptionKey(), nonce) : null
  const ciphertext = cipher && password
    ? Buffer.concat([cipher.update(password, "utf8"), cipher.final()]).toString("base64")
    : String(existing[0].ciphertext)
  const authTag = cipher ? cipher.getAuthTag().toString("base64") : String(existing[0].auth_tag)
  const rows = await sql`
    INSERT INTO control_smtp_accounts
      (user_id, email, host, port, secure, username, from_email, ciphertext, nonce, auth_tag, enabled)
    VALUES (${session.access.user.id}::uuid, ${session.access.user.email}, ${host}, ${port}, ${secure},
      ${username.trim()}, ${fromEmail.trim().toLowerCase()}, ${ciphertext}, ${nonce.toString("base64")}, ${authTag}, ${enabled})
    ON CONFLICT (user_id) DO UPDATE SET
      email = EXCLUDED.email,
      host = EXCLUDED.host,
      port = EXCLUDED.port,
      secure = EXCLUDED.secure,
      username = EXCLUDED.username,
      from_email = EXCLUDED.from_email,
      ciphertext = EXCLUDED.ciphertext,
      nonce = EXCLUDED.nonce,
      auth_tag = EXCLUDED.auth_tag,
      enabled = EXCLUDED.enabled,
      updated_at = now()
    RETURNING host, port, secure, username, from_email, enabled, updated_at
  `
  return Response.json({ smtp: metadata(rows[0]) }, { headers: { "Cache-Control": "no-store" } })
}

export async function DELETE(request: Request) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const sql = db()
  await sql`
    WITH removed AS (
      DELETE FROM control_smtp_accounts
      WHERE user_id = ${session.access.user.id}::uuid
      RETURNING user_id
    )
    UPDATE control_automations SET enabled = false, updated_at = now()
    WHERE owner_user_id IN (SELECT user_id FROM removed) AND kind = 'email_reminder'
  `
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
}
