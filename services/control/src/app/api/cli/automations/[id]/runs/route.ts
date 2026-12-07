import { activeCli, apiError } from "@/lib/cli-api"
import { runResponse } from "@/lib/automations"
import { db } from "@/lib/db"

export const runtime = "nodejs"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await activeCli(request)
  if ("error" in session) return session.error
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return apiError("Invalid automation ID", 400)
  }
  const url = new URL(request.url)
  const requestedLimit = Number(url.searchParams.get("limit") ?? 20)
  const limit = Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit <= 100 ? requestedLimit : 20
  const sql = db()
  const automation = await sql`
    SELECT 1 FROM control_automations
    WHERE id = ${id}::uuid AND owner_user_id = ${session.access.user.id}::uuid
      AND owner_email = ${session.access.user.email} LIMIT 1
  `
  if (!automation.length) return apiError("Automation not found", 404)
  const rows = await sql`
    SELECT r.id, r.automation_id, r.scheduled_for, r.status, r.attempt,
      r.output, r.error, r.created_at, r.finished_at
    FROM control_automation_runs r
    JOIN control_automations a ON a.id = r.automation_id
    WHERE a.id = ${id}::uuid AND a.owner_user_id = ${session.access.user.id}::uuid
      AND a.owner_email = ${session.access.user.email}
    ORDER BY r.scheduled_for DESC LIMIT ${limit}
  `
  return Response.json({ runs: rows.map(runResponse) }, { headers: { "Cache-Control": "no-store" } })
}
