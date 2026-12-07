import { authenticateCliBearer, consumeCredit, refundCredit } from "@/lib/cli-auth"
import { getOpenAIKey } from "@/lib/openai-key"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const maxBodyBytes = 128 * 1024
const maxOutputTokens = 4_096

function error(message: string, status: number) {
  return Response.json({ error: { message, type: "gcode_error" } }, { status, headers: { "cache-control": "no-store" } })
}

async function readBoundedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > maxBodyBytes) return null
  if (!request.body) return ""
  const reader = request.body.getReader()
  const chunks: Buffer[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBodyBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(Buffer.from(value))
    }
  } catch {
    return null
  }
  return Buffer.concat(chunks, size).toString("utf8")
}

function textOnlyMessages(messages: unknown[]): boolean {
  return messages.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false
    const message = item as Record<string, unknown>
    if (typeof message.content === "string" || message.content === null) return true
    if (!Array.isArray(message.content)) return false
    return message.content.every((part) => part && typeof part === "object" && !Array.isArray(part)
      && (part as Record<string, unknown>).type === "text"
      && typeof (part as Record<string, unknown>).text === "string")
  })
}

export async function POST(request: Request) {
  const identity = await authenticateCliBearer(request.headers.get("authorization"))
  if (identity.status !== 200) return error(identity.status === 401 ? "Sign in to Gcode" : "Access revoked", identity.status)
  if (!identity.entitlement?.active) return error("No active credit allowance", 402)

  const key = await getOpenAIKey()
  if (!key) return error("OpenAI is not configured by the administrator", 503)

  const raw = await readBoundedBody(request)
  if (raw === null) return error("Request exceeds the Gcode size limit", 413)

  let input: unknown
  try {
    input = JSON.parse(raw)
  } catch {
    return error("Invalid JSON request", 400)
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return error("Invalid model request", 400)
  const body = input as Record<string, unknown>
  if (!Array.isArray(body.messages) || body.messages.length === 0) return error("Messages are required", 400)
  if (!textOnlyMessages(body.messages)) return error("Only text messages are supported", 400)
  if (body.n !== undefined && body.n !== 1) return error("Only one completion is allowed per request", 400)

  const requestedMax = Number(body.max_completion_tokens ?? body.max_tokens)
  const outputLimit = Number.isFinite(requestedMax) && requestedMax > 0
    ? Math.min(Math.floor(requestedMax), maxOutputTokens)
    : maxOutputTokens
  const stream = body.stream === true
  const safeBody = { ...body }
  delete safeBody.max_tokens
  delete safeBody.stream_options
  delete safeBody.audio
  delete safeBody.modalities
  delete safeBody.prediction
  delete safeBody.logprobs
  delete safeBody.top_logprobs
  delete safeBody.n
  const model = process.env.GCODE_OPENAI_MODEL?.trim() || "gpt-6-sol"
  const payload = {
    ...safeBody,
    model,
    ...(model === "gpt-6-sol" ? { reasoning_effort: "none" } : {}),
    max_completion_tokens: outputLimit,
    store: false,
    user: identity.access.user.id,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  }

  const reservation = await consumeCredit(identity.access.user.email, identity.access.user.id)
  if (!reservation) return error("Credit allowance exhausted", 402)

  let upstream: Response
  try {
    upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: request.signal,
      cache: "no-store",
    })
  } catch {
    await refundCredit(identity.access.user.email, reservation.startsAt, reservation.endsAt)
    return error("Could not reach OpenAI", 502)
  }

  if (!upstream.ok) {
    await refundCredit(identity.access.user.email, reservation.startsAt, reservation.endsAt)
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? (stream ? "text/event-stream" : "application/json"),
      "cache-control": "no-store",
      ...(stream ? { "x-accel-buffering": "no" } : {}),
    },
  })
}
