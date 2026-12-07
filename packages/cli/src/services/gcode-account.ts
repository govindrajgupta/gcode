import { createHash } from "node:crypto"
import { chmod, mkdir, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

type StoredAccount = {
  token: string
  expiresAt: string
  controlURL: string
}

let currentSession: StoredAccount | undefined

export type Access = {
  user: { id: string; email: string }
  role: "admin" | "user"
  entitlement: null | {
    periodKind: "month" | "year" | "custom"
    startsAt: string
    endsAt: string
    unlimited: boolean
    creditLimit: number | null
    creditUsed: number
    creditsRemaining: number | null
    active: boolean
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function controlURL(value = process.env.GCODE_CONTROL_URL ?? "https://gcode.enxtai.in") {
  const url = new URL(value)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && local)) || url.username || url.password)
    throw new Error("GCODE_CONTROL_URL must be an HTTPS origin (HTTP is allowed only for localhost)")
  if (url.pathname !== "/" || url.search || url.hash)
    throw new Error("GCODE_CONTROL_URL must be an origin without a path, query, or fragment")
  return url.origin
}

function accountFile() {
  const base =
    process.env.GCODE_CONFIG_DIR ??
    path.join(
      process.platform === "win32"
        ? (process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"))
        : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config")),
      "Gcode",
    )
  return path.join(base, "account.json")
}

export async function clearLegacy() {
  await rm(accountFile(), { force: true })
}

async function request(origin: string, pathname: string, init: RequestInit, signal?: AbortSignal, timeoutMs = 10_000) {
  const timeout = AbortSignal.timeout(timeoutMs)
  try {
    return await fetch(new URL(pathname, origin), {
      ...init,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch {
    throw new Error(`Could not reach the Gcode control service at ${origin}`)
  }
}

async function body(response: Response) {
  try {
    return (await response.json()) as unknown
  } catch {
    throw new Error("The Gcode control service returned an invalid response")
  }
}

function load() {
  if (currentSession) return currentSession
  if (process.env.GCODE_API_TOKEN)
    return {
      token: process.env.GCODE_API_TOKEN,
      expiresAt: process.env.GCODE_TOKEN_EXPIRES_AT ?? new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      controlURL: controlURL(),
    }
  return undefined
}

export function hasSessionToken() {
  return Boolean(currentSession || process.env.GCODE_API_TOKEN)
}

export async function startOtp(email: string, signal?: AbortSignal) {
  const response = await request(
    controlURL(),
    "/api/cli/otp/start",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) },
    signal,
    90_000,
  )
  if (!response.ok) throw new Error(`Could not send the Gcode sign-in code (HTTP ${response.status})`)
  const value = await body(response)
  if (
    !record(value) ||
    typeof value.challengeToken !== "string" ||
    !value.challengeToken ||
    typeof value.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(value.expiresAt))
  ) throw new Error("The Gcode control service returned an invalid sign-in challenge")
  return { challengeToken: value.challengeToken, expiresAt: value.expiresAt }
}

export async function verifyOtp(challengeToken: string, otp: string, signal?: AbortSignal) {
  if (!/^\d{6}$/.test(otp)) throw new Error("Enter the six-digit code")
  const origin = controlURL()
  const response = await request(
    origin,
    "/api/cli/otp/verify",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeToken, otp }),
    },
    signal,
  )
  if (!response.ok) throw new Error(`The Gcode sign-in code was not accepted (HTTP ${response.status})`)
  const value = await body(response)
  if (
    !record(value) ||
    typeof value.token !== "string" ||
    !value.token ||
    value.tokenType !== "Bearer" ||
    typeof value.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    !record(value.user) ||
    typeof value.user.id !== "string" ||
    typeof value.user.email !== "string" ||
    (value.entitlement !== null && !record(value.entitlement))
  ) throw new Error("The Gcode control service returned an invalid sign-in token")
  currentSession = { token: value.token, expiresAt: value.expiresAt, controlURL: origin }
  process.env.GCODE_API_TOKEN = value.token
  process.env.GCODE_TOKEN_EXPIRES_AT = value.expiresAt
}

export async function access() {
  const account = load()
  if (!account) throw new Error("Sign in with a fresh code to use Gcode")
  if (account.controlURL !== controlURL())
    throw new Error("GCODE_CONTROL_URL changed. Run gcode account login for this service")
  if (Date.parse(account.expiresAt) <= Date.now())
    throw new Error("Gcode sign-in expired. Run gcode account login again")
  const response = await request(account.controlURL, "/api/cli/access", {
    headers: { authorization: `Bearer ${account.token}` },
  }, undefined, 90_000)
  if (response.status === 401) throw new Error("Gcode sign-in expired. Run gcode account login again")
  if (response.status === 403) throw new Error("Gcode access was not approved or has been revoked")
  if (!response.ok) throw new Error(`Could not check Gcode access (HTTP ${response.status})`)
  const value = await body(response)
  if (
    !record(value) ||
    !record(value.user) ||
    typeof value.user.id !== "string" ||
    typeof value.user.email !== "string" ||
    (value.role !== "admin" && value.role !== "user") ||
    (value.entitlement !== null && (!record(value.entitlement) || typeof value.entitlement.active !== "boolean"))
  )
    throw new Error("The Gcode control service returned invalid access information")
  return { account, access: value as Access }
}

export async function requireWorkAccess() {
  const current = await requireIdentityAccess()
  if (current.access.entitlement?.active !== true)
    throw new Error("No active Gcode credits. Ask an admin to assign an allowance in the control panel")
  return current.access
}

export async function cliRequest(pathname: string, init: RequestInit = {}) {
  const current = await access()
  if (current.access.entitlement?.active !== true)
    throw new Error("No active Gcode credits. Ask an admin to assign an allowance in the control panel")
  const headers = new Headers(init.headers)
  headers.set("authorization", `Bearer ${current.account.token}`)
  if (init.body) headers.set("content-type", "application/json")
  const response = await request(current.account.controlURL, pathname, {
    ...init,
    headers,
  })
  if (response.status === 401) throw new Error("Gcode sign-in expired. Run gcode account login again")
  if (response.status === 403) throw new Error("Gcode access was not approved or has been revoked")
  if (response.status === 402) throw new Error("No active Gcode credits. Ask an admin to assign an allowance in the control panel")
  if (!response.ok) throw new Error(`The Gcode control service rejected the request (HTTP ${response.status})`)
  if (response.status === 204) return undefined
  return body(response)
}

export async function requireIdentityAccess() {
  const current = await access()
  await prepareRuntime(current.account, current.access)
  return current
}

export function globalPaths() {
  const dataRoot = process.env.XDG_DATA_HOME
  const cacheRoot = process.env.XDG_CACHE_HOME
  const stateRoot = process.env.XDG_STATE_HOME
  const config = process.env.OPENCODE_CONFIG_DIR
  if (!dataRoot || !cacheRoot || !stateRoot || !config || !process.env.GCODE_USER_ID)
    throw new Error("Gcode user workspace is not initialized")
  const data = path.join(dataRoot, "gcode")
  const cache = path.join(cacheRoot, "gcode")
  const state = path.join(stateRoot, "gcode")
  return {
    data,
    cache,
    state,
    config,
    bin: path.join(cache, "bin"),
    log: path.join(data, "log"),
    repos: path.join(data, "repos"),
  }
}

export async function checkForCommand(work: boolean) {
  if (work) {
    await requireWorkAccess()
    return
  }
  await requireIdentityAccess()
}

async function prepareRuntime(account: StoredAccount, allowed: Access) {
  const value = process.env.OPENCODE_CONFIG_CONTENT
  const parsed: unknown = (() => {
    if (!value) return {}
    try {
      return JSON.parse(value) as unknown
    } catch {
      throw new Error("OPENCODE_CONFIG_CONTENT must be valid JSON")
    }
  })()
  if (!record(parsed)) throw new Error("OPENCODE_CONFIG_CONTENT must be a JSON object")
  const providers = record(parsed.providers) ? parsed.providers : {}
  const prior = record(providers.gcode) ? providers.gcode : {}
  const models = record(prior.models) ? prior.models : {}
  const model = (process.env.GCODE_MODEL ?? "gpt-6-sol").trim()
  if (!model || model.includes("/")) throw new Error("GCODE_MODEL must be a model ID without a provider prefix")
  const accountDir = path.dirname(accountFile())
  const userDir = path.join(accountDir, "users", createHash("sha256").update(allowed.user.id).digest("hex"))
  await Promise.all(["data", "config", "state", "cache"].map((name) => mkdir(path.join(userDir, name), { recursive: true, mode: 0o700 })))
  if (process.platform !== "win32") await chmod(userDir, 0o700)
  // Keep the user-scoped roots stable for the life of this process and its private server.
  process.env.GCODE_CONFIG_DIR = accountDir
  process.env.XDG_DATA_HOME = path.join(userDir, "data")
  process.env.XDG_CONFIG_HOME = path.join(userDir, "config")
  process.env.XDG_STATE_HOME = path.join(userDir, "state")
  process.env.XDG_CACHE_HOME = path.join(userDir, "cache")
  process.env.OPENCODE_CONFIG_DIR = path.join(userDir, "config", "gcode")
  process.env.GCODE_API_TOKEN = account.token
  process.env.GCODE_USER_ID = allowed.user.id
  process.env.OPENCODE_DB = path.join(userDir, "session.db")
  process.env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
    ...parsed,
    model: parsed.model ?? `gcode/${model}`,
    providers: {
      ...providers,
      gcode: {
        ...prior,
        name: "Gcode",
        env: ["GCODE_API_TOKEN"],
        package: "@opencode/ai/providers/openai-compatible",
        settings: { ...(record(prior.settings) ? prior.settings : {}), baseURL: `${account.controlURL}/api/v1` },
        models: { ...models, [model]: { name: model } },
      },
    },
  })
}

export async function logout() {
  const account = load()
  const response = account ? await request(account.controlURL, "/api/cli/token/revoke", {
    method: "POST",
    headers: { authorization: `Bearer ${account.token}` },
  }).catch(() => undefined) : undefined
  currentSession = undefined
  delete process.env.GCODE_API_TOKEN
  delete process.env.GCODE_TOKEN_EXPIRES_AT
  delete process.env.GCODE_USER_ID
  await clearLegacy()
  return { signedIn: Boolean(account), revoked: !account || response?.status === 204 || response?.status === 401 }
}

export async function revokeSession() {
  if (!currentSession) return
  const account = currentSession
  currentSession = undefined
  await request(account.controlURL, "/api/cli/token/revoke", {
    method: "POST",
    headers: { authorization: `Bearer ${account.token}` },
  }).catch(() => undefined)
}

export * as GcodeAccount from "./gcode-account"
