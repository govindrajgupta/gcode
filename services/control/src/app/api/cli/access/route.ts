import { authenticateCliBearer } from "@/lib/cli-auth"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const result = await authenticateCliBearer(request.headers.get("authorization"))
  if (result.status !== 200) {
    return Response.json({ error: result.status === 401 ? "Invalid token" : "Access denied" }, {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    })
  }
  return Response.json({ ...result.access, entitlement: result.entitlement }, {
    headers: { "Cache-Control": "no-store" },
  })
}
