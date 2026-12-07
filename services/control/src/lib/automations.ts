export function automationResponse(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: String(row.kind),
    cron: String(row.cron),
    timezone: String(row.timezone),
    nextRunAt: new Date(row.next_run_at as string).toISOString(),
    enabled: row.enabled === true,
    recipientEmail: row.recipient_email == null ? null : String(row.recipient_email),
    subject: row.subject == null ? null : String(row.subject),
    body: row.body == null ? null : String(row.body),
    taskPrompt: row.task_prompt == null ? null : String(row.task_prompt),
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  }
}

export function runResponse(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    automationId: String(row.automation_id),
    scheduledFor: new Date(row.scheduled_for as string).toISOString(),
    status: String(row.status),
    attempt: Number(row.attempt),
    output: row.output == null ? null : String(row.output),
    error: row.error == null ? null : String(row.error),
    createdAt: new Date(row.created_at as string).toISOString(),
    finishedAt: row.finished_at == null ? null : new Date(row.finished_at as string).toISOString(),
  }
}
