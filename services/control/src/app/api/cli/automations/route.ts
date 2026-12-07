import { activeCli, apiError } from "@/lib/cli-api"
import { automationResponse } from "@/lib/automations"
import { db } from "@/lib/db"
import { nextDailyRun } from "@/lib/schedule"

export const runtime = "nodejs"

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function GET(request: Request) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const sql = db()
  const rows = await sql`
    SELECT id, name, kind, cron, timezone, next_run_at, enabled, recipient_email,
      subject, body, task_prompt, created_at, updated_at
    FROM control_automations
    WHERE owner_user_id = ${session.access.user.id}::uuid AND owner_email = ${session.access.user.email}
    ORDER BY created_at DESC LIMIT 100
  `
  return Response.json({ automations: rows.map(automationResponse) }, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const input: unknown = await request.json().catch(() => null)
  if (!input || typeof input !== "object" || Array.isArray(input)) return apiError("Invalid automation", 400)
  const body = input as Record<string, unknown>
  const name = typeof body.name === "string" ? body.name.trim() : ""
  const kind = body.kind
  const recipientEmail = typeof body.recipientEmail === "string" ? body.recipientEmail.trim().toLowerCase() : null
  const subject = typeof body.subject === "string" ? body.subject.trim() : null
  const messageBody = typeof body.body === "string" ? body.body.trim() : null
  const taskPrompt = typeof body.taskPrompt === "string" ? body.taskPrompt.trim() : null
  if (!name || name.length > 120 || (kind !== "email_reminder" && kind !== "agent_task") ||
    typeof body.cron !== "string" || typeof body.timezone !== "string") {
    return apiError("Invalid automation", 400)
  }
  if (kind === "email_reminder" && (!recipientEmail || recipientEmail.length > 254 || !emailPattern.test(recipientEmail) ||
    !subject || subject.length > 200 || !messageBody || messageBody.length > 10_000)) {
    return apiError("Email reminder needs a valid recipient, subject, and body", 400)
  }
  if (kind === "agent_task" && (!taskPrompt || taskPrompt.length > 4_000)) {
    return apiError("Agent task needs a prompt", 400)
  }
  let schedule: ReturnType<typeof nextDailyRun>
  try {
    schedule = nextDailyRun(body.cron, body.timezone)
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "Invalid schedule", 400)
  }
  const sql = db()
  const count = await sql`
    SELECT count(*)::integer AS count FROM control_automations
    WHERE owner_user_id = ${session.access.user.id}::uuid
  `
  if (Number(count[0]?.count) >= 50) return apiError("Automation limit reached", 409)
  if (kind === "email_reminder") {
    const smtp = await sql`
      SELECT 1 FROM control_smtp_accounts
      WHERE user_id = ${session.access.user.id}::uuid AND email = ${session.access.user.email} AND enabled = true LIMIT 1
    `
    if (!smtp.length) return apiError("Configure SMTP before creating email reminders", 409)
  }
  const rows = await sql`
    INSERT INTO control_automations
      (owner_user_id, owner_email, name, kind, cron, timezone, next_run_at,
       recipient_email, subject, body, task_prompt)
    SELECT ${session.access.user.id}::uuid, ${session.access.user.email}, ${name}, ${kind},
      ${schedule.cron}, ${schedule.timezone}, ${schedule.nextRunAt}::timestamptz,
      ${kind === "email_reminder" ? recipientEmail : null},
      ${kind === "email_reminder" ? subject : null},
      ${kind === "email_reminder" ? messageBody : null},
      ${kind === "agent_task" ? taskPrompt : null}
    FROM control_allowed_users a
    JOIN neon_auth."user" u ON u.id = a.auth_user_id
    JOIN control_entitlements e ON e.email = a.email
    WHERE a.email = ${session.access.user.email} AND a.enabled = true
      AND a.auth_user_id = ${session.access.user.id}::uuid AND u."emailVerified" = true
      AND e.starts_at <= now() AND e.ends_at > now() AND (e.unlimited OR e.credit_used < e.credit_limit)
    RETURNING id, name, kind, cron, timezone, next_run_at, enabled, recipient_email,
      subject, body, task_prompt, created_at, updated_at
  `
  if (!rows[0]) return apiError("Access or allowance changed", 403)
  return Response.json({ automation: automationResponse(rows[0]) }, { status: 201, headers: { "Cache-Control": "no-store" } })
}
