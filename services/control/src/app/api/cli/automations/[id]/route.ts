import { activeCli, apiError } from "@/lib/cli-api"
import { automationResponse } from "@/lib/automations"
import { db } from "@/lib/db"
import { nextDailyRun } from "@/lib/schedule"

export const runtime = "nodejs"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return apiError("Invalid automation ID", 400)
  }
  const body: unknown = await request.json().catch(() => null)
  const enabled = body && typeof body === "object" && "enabled" in body ? body.enabled : null
  if (typeof enabled !== "boolean") return apiError("enabled must be true or false", 400)
  const sql = db()
  const existing = await sql`
    SELECT kind, cron, timezone, next_run_at FROM control_automations
    WHERE id = ${id}::uuid AND owner_user_id = ${session.access.user.id}::uuid
      AND owner_email = ${session.access.user.email} LIMIT 1
  `
  if (!existing[0]) return apiError("Automation not found", 404)
  let nextRunAt = new Date(existing[0].next_run_at as string).toISOString()
  if (enabled) {
    if (existing[0].kind === "email_reminder") {
      const smtp = await sql`
        SELECT 1 FROM control_smtp_accounts
        WHERE user_id = ${session.access.user.id}::uuid
          AND email = ${session.access.user.email} AND enabled = true LIMIT 1
      `
      if (!smtp.length) return apiError("Configure SMTP before enabling email reminders", 409)
    }
    try {
      nextRunAt = nextDailyRun(String(existing[0].cron), String(existing[0].timezone)).nextRunAt
    } catch {
      return apiError("Stored schedule is invalid", 409)
    }
  }
  const rows = await sql`
    UPDATE control_automations a
    SET enabled = ${enabled}, next_run_at = ${nextRunAt}::timestamptz, updated_at = now()
    WHERE a.id = ${id}::uuid AND a.owner_user_id = ${session.access.user.id}::uuid
      AND a.owner_email = ${session.access.user.email}
      AND EXISTS (
        SELECT 1 FROM control_allowed_users u
        WHERE u.email = a.owner_email AND u.auth_user_id = a.owner_user_id AND u.enabled = true
      )
    RETURNING id, name, kind, cron, timezone, next_run_at, enabled, recipient_email,
      subject, body, task_prompt, created_at, updated_at
  `
  if (!rows[0]) return apiError("Automation not found or access revoked", 404)
  return Response.json({ automation: automationResponse(rows[0]) }, { headers: { "Cache-Control": "no-store" } })
}
