import { auth } from "@/lib/auth/server"
import { normalizedEmail } from "@/lib/access"
import { db } from "@/lib/db"

const handlers = auth.handler()
export const { GET, PUT, PATCH, DELETE } = handlers

export async function POST(request: Request, context: Parameters<typeof handlers.POST>[1]) {
  if (new URL(request.url).pathname.endsWith("/sign-up/email")) {
    const body: unknown = await request.clone().json().catch(() => null)
    const email = body && typeof body === "object" && "email" in body ? body.email : null
    if (typeof email !== "string") return Response.json({ error: "Invalid email" }, { status: 400 })
    const sql = db()
    const rows = await sql`
      SELECT 1 FROM control_allowed_users WHERE email = ${normalizedEmail(email)} AND enabled = true LIMIT 1
    `
    if (!rows.length) return Response.json({ error: "This email has not been approved" }, { status: 403 })
  }
  return handlers.POST(request, context)
}
