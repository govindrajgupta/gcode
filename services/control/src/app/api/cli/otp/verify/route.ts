import { accessForIdentity, normalizedEmail } from "@/lib/access"
import { cliNeonAuth } from "@/lib/auth/cli"
import { entitlementForEmail, hashSecret, randomSecret } from "@/lib/cli-auth"
import { db } from "@/lib/db"

export const runtime = "nodejs"

const noStore = { "Cache-Control": "no-store" }

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const challengeToken = body && typeof body === "object" && "challengeToken" in body ? body.challengeToken : null
  const otp = body && typeof body === "object" && "otp" in body ? body.otp : null
  if (typeof challengeToken !== "string" || !/^[A-Za-z0-9_-]{40,}$/.test(challengeToken)
    || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    return Response.json({ error: "Challenge and six-digit code required" }, { status: 400, headers: noStore })
  }

  const sql = db()
  const challengeHash = hashSecret(challengeToken)
  const challenges = await sql`
    UPDATE control_cli_otp_challenges
    SET attempts = attempts + 1
    WHERE challenge_hash = ${challengeHash} AND consumed_at IS NULL
      AND expires_at > now() AND attempts < 5
    RETURNING email, attempts
  `
  if (!challenges.length) {
    return Response.json({ error: "Challenge expired, used, or locked" }, { status: 410, headers: noStore })
  }
  const email = challenges[0].email as string

  let user: { id: string; email: string; emailVerified: boolean } | null = null
  try {
    const { data, error } = await cliNeonAuth().signIn.emailOtp({ email, otp })
    if (error || !data?.user) {
      return Response.json({ error: "Invalid or expired code" }, { status: 401, headers: noStore })
    }
    user = { id: data.user.id, email: data.user.email, emailVerified: data.user.emailVerified === true }
  } catch {
    return Response.json({ error: "Unable to verify code" }, { status: 502, headers: noStore })
  }

  if (!user.emailVerified || normalizedEmail(user.email) !== email ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) {
    return Response.json({ error: "Access denied" }, { status: 403, headers: noStore })
  }
  const identities = await sql`
    SELECT id::text AS id, email, "emailVerified" AS verified
    FROM neon_auth."user" WHERE id = ${user.id}::uuid LIMIT 1
  `
  const identity = identities[0]
  if (!identity || identity.verified !== true || normalizedEmail(identity.email as string) !== email) {
    return Response.json({ error: "Access denied" }, { status: 403, headers: noStore })
  }
  const access = await accessForIdentity({ id: user.id, email, emailVerified: true })
  if (!access) return Response.json({ error: "Access denied" }, { status: 403, headers: noStore })
  const entitlement = await entitlementForEmail(access.user.email)

  const token = randomSecret()
  const issued = await sql`
    WITH ready AS (
      UPDATE control_cli_otp_challenges
      SET consumed_at = now()
      WHERE challenge_hash = ${challengeHash} AND consumed_at IS NULL AND expires_at > now()
        AND attempts BETWEEN 1 AND 5 AND email = ${email}
      RETURNING email
    )
    INSERT INTO control_cli_tokens (token_hash, user_id, email, expires_at, auth_method)
    SELECT ${hashSecret(token)}, ${user.id}::uuid, ready.email,
      now() + interval '2 hours', 'email_otp'
    FROM ready
    JOIN control_allowed_users a ON a.email = ready.email AND a.enabled = true
      AND a.auth_user_id = ${user.id}::uuid
    JOIN neon_auth."user" u ON u.id = a.auth_user_id
      AND u."emailVerified" = true AND lower(u.email) = a.email
    RETURNING expires_at
  `
  if (!issued.length) return Response.json({ error: "Challenge already used or access denied" }, {
    status: 410, headers: noStore,
  })

  return Response.json({
    token,
    tokenType: "Bearer",
    expiresAt: new Date(issued[0].expires_at as string).toISOString(),
    user: access.user,
    entitlement,
  }, { headers: noStore })
}
