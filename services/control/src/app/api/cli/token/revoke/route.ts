import { db } from "@/lib/db"
import { hashSecret } from "@/lib/cli-auth"

export const runtime = "nodejs"

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i)?.[1]
  if (!token) return Response.json({ error: "Invalid token" }, { status: 401 })
  const sql = db()
  await sql`
    UPDATE control_cli_tokens SET revoked_at = now()
    WHERE token_hash = ${hashSecret(token)} AND revoked_at IS NULL
  `
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
}
