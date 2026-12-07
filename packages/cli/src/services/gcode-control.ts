import { GcodeAccount } from "./gcode-account"

export type SmtpSettings = {
  host: string
  port: number
  secure: boolean
  username: string
  fromEmail: string
  enabled: boolean
  updatedAt: string
  configured: true
}

export type Automation = {
  id: string
  name: string
  kind: "email_reminder" | "agent_task"
  cron: string
  timezone: string
  nextRunAt: string | null
  enabled: boolean
}

export type AutomationRun = {
  id: string
  automationId: string
  scheduledFor: string
  status: string
  attempt: number
  createdAt: string
  finishedAt: string | null
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function invalid() {
  return new Error("The Gcode control service returned invalid automation settings")
}

function automation(value: unknown): Automation {
  if (
    !record(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    (value.kind !== "email_reminder" && value.kind !== "agent_task") ||
    typeof value.cron !== "string" ||
    typeof value.timezone !== "string" ||
    (value.nextRunAt !== null && typeof value.nextRunAt !== "string") ||
    typeof value.enabled !== "boolean"
  ) throw invalid()
  return value as Automation
}

export async function smtpStatus(): Promise<SmtpSettings | null> {
  const value = await GcodeAccount.cliRequest("/api/cli/smtp")
  if (!record(value) || !("smtp" in value)) throw invalid()
  if (value.smtp === null) return null
  if (
    !record(value.smtp) ||
    typeof value.smtp.host !== "string" ||
    typeof value.smtp.port !== "number" ||
    typeof value.smtp.secure !== "boolean" ||
    typeof value.smtp.username !== "string" ||
    typeof value.smtp.fromEmail !== "string" ||
    typeof value.smtp.enabled !== "boolean" ||
    typeof value.smtp.updatedAt !== "string" ||
    value.smtp.configured !== true
  ) throw invalid()
  return value.smtp as SmtpSettings
}

export async function smtpSetup(input: {
  host: string
  port: number
  secure: boolean
  username: string
  fromEmail: string
  enabled: boolean
  password?: string
}) {
  const value = await GcodeAccount.cliRequest("/api/cli/smtp", { method: "PUT", body: JSON.stringify(input) })
  if (!record(value) || !record(value.smtp) || value.smtp.configured !== true) throw invalid()
}

export async function smtpRemove() {
  await GcodeAccount.cliRequest("/api/cli/smtp", { method: "DELETE" })
}

export async function automationCreate(input: {
  name: string
  kind: "email_reminder" | "agent_task"
  cron: string
  timezone: string
  recipientEmail?: string
  subject?: string
  body?: string
  taskPrompt?: string
}) {
  const value = await GcodeAccount.cliRequest("/api/cli/automations", { method: "POST", body: JSON.stringify(input) })
  if (!record(value)) throw invalid()
  return automation(value.automation)
}

export async function automationList() {
  const value = await GcodeAccount.cliRequest("/api/cli/automations")
  if (!record(value) || !Array.isArray(value.automations)) throw invalid()
  return value.automations.map(automation)
}

export async function automationEnabled(id: string, enabled: boolean) {
  const value = await GcodeAccount.cliRequest(`/api/cli/automations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  })
  if (!record(value)) throw invalid()
  return automation(value.automation)
}

export async function automationRuns(id: string, limit: number): Promise<AutomationRun[]> {
  const value = await GcodeAccount.cliRequest(
    `/api/cli/automations/${encodeURIComponent(id)}/runs?limit=${limit}`,
  )
  if (!record(value) || !Array.isArray(value.runs)) throw invalid()
  return value.runs.map((run) => {
    if (
      !record(run) ||
      typeof run.id !== "string" ||
      typeof run.automationId !== "string" ||
      typeof run.scheduledFor !== "string" ||
      typeof run.status !== "string" ||
      typeof run.attempt !== "number" ||
      typeof run.createdAt !== "string" ||
      (run.finishedAt !== null && typeof run.finishedAt !== "string")
    ) throw invalid()
    return run as AutomationRun
  })
}

export * as GcodeControl from "./gcode-control"
