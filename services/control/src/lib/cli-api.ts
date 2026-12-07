import { authenticateCliBearer } from "@/lib/cli-auth"

export function apiError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } })
}

export async function activeCli(request: Request) {
  const result = await authenticateCliBearer(request.headers.get("authorization"))
  if (result.status !== 200) {
    return { error: apiError(result.status === 401 ? "Invalid token" : "Access denied", result.status) }
  }
  if (!result.entitlement?.active) return { error: apiError("No active credit allowance", 402) }
  return { access: result.access }
}
