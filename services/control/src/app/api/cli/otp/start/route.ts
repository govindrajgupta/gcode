import { normalizedEmail } from "@/lib/access"
import { cliNeonAuth } from "@/lib/auth/cli"
import { hashSecret, randomSecret } from "@/lib/cli-auth"
import { db } from "@/lib/db"

export const runtime = "nodejs"

const noStore = { "Cache-Control": "no-store" }

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const rawEmail = body && typeof body === "object" && "email" in body ? body.email : null
  const email = typeof rawEmail === "string" ? normalizedEmail(rawEmail) : ""
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: "Valid email required" }, { status: 400, headers: noStore })
  }
  const sql = db()
  const allowed = await sql`
    SELECT 1 FROM control_allowed_users
    WHERE email = ${email} AND enabled = true LIMIT 1
  `
  if (!allowed.length) return Response.json({ error: "Access denied" }, { status: 403, headers: noStore })

  // One send per minute and three per 15 minutes, atomically per email.
  const limit = await sql`
    INSERT INTO control_cli_otp_limits (email, window_started_at, send_count, last_sent_at)
    VALUES (${email}, now(), 1, now())
    ON CONFLICT (email) DO UPDATE SET
      window_started_at = CASE
        WHEN control_cli_otp_limits.window_started_at <= now() - interval '15 minutes'
        THEN now() ELSE control_cli_otp_limits.window_started_at END,
      send_count = CASE
        WHEN control_cli_otp_limits.window_started_at <= now() - interval '15 minutes'
        THEN 1 ELSE control_cli_otp_limits.send_count + 1 END,
      last_sent_at = now()
    WHERE control_cli_otp_limits.window_started_at <= now() - interval '15 minutes'
       OR (control_cli_otp_limits.send_count < 3
           AND control_cli_otp_limits.last_sent_at <= now() - interval '1 minute')
    RETURNING email
  `
  if (!limit.length) {
    return Response.json({ error: "Too many code requests. Try again later." }, {
      status: 429, headers: { ...noStore, "Retry-After": "60" },
    })
  }

  const challengeToken = randomSecret()
  const challengeHash = hashSecret(challengeToken)
  const challenges = await sql`
    INSERT INTO control_cli_otp_challenges (challenge_hash, email, expires_at)
    SELECT ${challengeHash}, email, now() + interval '5 minutes'
    FROM control_allowed_users WHERE email = ${email} AND enabled = true
    RETURNING expires_at
  `
  if (!challenges.length) return Response.json({ error: "Access denied" }, { status: 403, headers: noStore })

  try {
    const { error } = await cliNeonAuth().emailOtp.sendVerificationOtp({ email, type: "sign-in" })
    if (error) throw error
  } catch {
    await sql`
      UPDATE control_cli_otp_challenges SET consumed_at = now()
      WHERE challenge_hash = ${challengeHash} AND consumed_at IS NULL
    `
    return Response.json({ error: "Unable to send verification code" }, { status: 502, headers: noStore })
  }

  return Response.json({ challengeToken, expiresAt: new Date(challenges[0].expires_at as string).toISOString() }, {
    status: 201, headers: noStore,
  })
}
