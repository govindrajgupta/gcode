import { createDecipheriv } from "node:crypto"
import { lookup } from "node:dns/promises"
import { attachDatabasePool } from "@neon/functions"
import { parseTriggerDelivery } from "@neon/functions/triggers"
import { CronExpressionParser } from "cron-parser"
import ipaddr from "ipaddr.js"
import nodemailer from "nodemailer"
import { Pool } from "pg"

type Automation = {
  id: string
  owner_user_id: string
  owner_email: string
  name: string
  kind: "email_reminder" | "agent_task"
  cron: string | null
  timezone: string
  next_run_at: Date
  recipient_email: string | null
  subject: string | null
  body: string | null
  task_prompt: string | null
}

type Run = Automation & {
  run_id: string
  attempt: number
  scheduled_for: Date
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
attachDatabasePool(pool)

function decrypt(ciphertext: string, nonce: string, authTag: string) {
  const key = process.env.GCODE_ENCRYPTION_KEY
  if (!key || !/^[0-9a-f]{64}$/i.test(key)) throw new Error("GCODE_ENCRYPTION_KEY is not configured")
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), Buffer.from(nonce, "base64"))
  decipher.setAuthTag(Buffer.from(authTag, "base64"))
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]).toString("utf8")
}

function nextOccurrence(cron: string, timezone: string, after: Date) {
  return CronExpressionParser.parse(cron, { currentDate: after, tz: timezone }).next().toDate()
}

async function enqueueDue() {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const due = await client.query<Automation>(
      `SELECT * FROM control_automations
       WHERE enabled = true AND next_run_at <= now()
       ORDER BY next_run_at LIMIT 20 FOR UPDATE SKIP LOCKED`,
    )
    for (const job of due.rows) {
      await client.query(
        `INSERT INTO control_automation_runs (automation_id, scheduled_for, status)
         VALUES ($1, $2, 'pending') ON CONFLICT (automation_id, scheduled_for) DO NOTHING`,
        [job.id, job.next_run_at],
      )
      const next = job.cron ? nextOccurrence(job.cron, job.timezone, job.next_run_at) : null
      await client.query(
        `UPDATE control_automations
         SET next_run_at = COALESCE($2, next_run_at), enabled = $3, updated_at = now()
         WHERE id = $1`,
        [job.id, next, next !== null],
      )
    }
    await client.query("COMMIT")
    return due.rowCount ?? 0
  } catch (cause) {
    await client.query("ROLLBACK")
    throw cause
  } finally {
    client.release()
  }
}

async function claimRuns() {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const pending = await client.query<Run>(
      `SELECT r.id AS run_id, r.attempt, r.scheduled_for, a.*
       FROM control_automation_runs r
       JOIN control_automations a ON a.id = r.automation_id
       WHERE (r.status = 'pending' AND (r.lease_until IS NULL OR r.lease_until <= now()))
          OR (r.status = 'running' AND r.lease_until <= now())
       ORDER BY r.created_at LIMIT 20 FOR UPDATE OF r SKIP LOCKED`,
    )
    for (const run of pending.rows) {
      await client.query(
        `UPDATE control_automation_runs
         SET status = 'running', attempt = attempt + 1, lease_until = now() + interval '5 minutes'
         WHERE id = $1`,
        [run.run_id],
      )
    }
    await client.query("COMMIT")
    return pending.rows.map((run) => ({ ...run, attempt: run.attempt + 1 }))
  } catch (cause) {
    await client.query("ROLLBACK")
    throw cause
  } finally {
    client.release()
  }
}

async function eligible(run: Run) {
  const result = await pool.query(
    `SELECT 1
     FROM control_allowed_users u
     JOIN control_entitlements e ON e.email = u.email
     JOIN neon_auth."user" auth ON auth.id = u.auth_user_id
     JOIN control_automations a ON a.id = $3
     WHERE u.email = $1 AND u.auth_user_id = $2 AND u.enabled = true
       AND auth."emailVerified" = true AND lower(auth.email) = u.email
       AND a.owner_user_id = u.auth_user_id AND a.owner_email = u.email AND a.enabled = true
       AND e.starts_at <= now() AND e.ends_at > now() AND (e.unlimited OR e.credit_used < e.credit_limit)
     LIMIT 1`,
    [run.owner_email, run.owner_user_id, run.id],
  )
  return result.rowCount === 1
}

async function sendReminder(run: Run) {
  const config = await pool.query<{
    host: string
    port: number
    secure: boolean
    username: string
    from_email: string
    ciphertext: string
    nonce: string
    auth_tag: string
  }>(
    `SELECT host, port, secure, username, from_email, ciphertext, nonce, auth_tag
     FROM control_smtp_accounts WHERE user_id = $1 AND enabled = true LIMIT 1`,
    [run.owner_user_id],
  )
  const smtp = config.rows[0]
  if (!smtp) throw new Error("SMTP account is not configured")
  if (![465, 587, 2525].includes(smtp.port)) throw new Error("SMTP port is not allowed")
  const addresses = await lookup(smtp.host, { all: true, verbatim: true })
  if (addresses.length === 0 || addresses.some((entry) => {
    const parsed = ipaddr.parse(entry.address)
    const ip = parsed.kind() === "ipv6" && (parsed as ipaddr.IPv6).isIPv4MappedAddress()
      ? (parsed as ipaddr.IPv6).toIPv4Address()
      : parsed
    return ip.range() !== "unicast"
  })) throw new Error("SMTP host does not resolve only to public addresses")
  const transport = nodemailer.createTransport({
    host: addresses[0]!.address,
    port: smtp.port,
    secure: smtp.secure,
    requireTLS: !smtp.secure,
    auth: { user: smtp.username, pass: decrypt(smtp.ciphertext, smtp.nonce, smtp.auth_tag) },
    tls: { servername: smtp.host },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  })
  await transport.sendMail({
    from: smtp.from_email,
    to: run.recipient_email!,
    subject: run.subject!,
    text: run.body!,
    messageId: `<gcode-${run.run_id}@${smtp.from_email.split("@")[1]}>`,
  })
  transport.close()
}

async function runAgentTask(run: Run) {
  const secret = await pool.query<{ ciphertext: string; nonce: string; auth_tag: string }>(
    "SELECT ciphertext, nonce, auth_tag FROM control_secret_settings WHERE name = 'openai_api_key' LIMIT 1",
  )
  const key = secret.rows[0]
  if (!key) throw new Error("OpenAI API key is not configured")
  const reserved = await pool.query<{ starts_at: Date; ends_at: Date }>(
    `UPDATE control_entitlements e
     SET credit_used = e.credit_used + 1, updated_at = now()
     FROM control_allowed_users u
     WHERE e.email = $1 AND u.email = e.email AND u.auth_user_id = $2 AND u.enabled = true
       AND e.starts_at <= now() AND e.ends_at > now() AND (e.unlimited OR e.credit_used < e.credit_limit)
     RETURNING e.starts_at, e.ends_at`,
    [run.owner_email, run.owner_user_id],
  )
  const period = reserved.rows[0]
  if (!period) throw new Error("No credits remain")
  let response: Response
  try {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${decrypt(key.ciphertext, key.nonce, key.auth_tag)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.GCODE_OPENAI_MODEL || "gpt-6.2-sol",
        max_completion_tokens: 2_048,
        store: false,
        messages: [
          { role: "system", content: "Complete the scheduled task using only the supplied prompt. You have no access to the user's local files or applications." },
          { role: "user", content: run.task_prompt },
        ],
      }),
    })
  } catch (cause) {
    await refund(run, period)
    throw cause
  }
  if (!response.ok) {
    await refund(run, period)
    throw new Error(`OpenAI request failed (${response.status})`)
  }
  const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
  return result.choices?.[0]?.message?.content ?? ""
}

async function refund(run: Run, period: { starts_at: Date; ends_at: Date }) {
  await pool.query(
    `UPDATE control_entitlements SET credit_used = credit_used - 1, updated_at = now()
     WHERE email = $1 AND starts_at = $2 AND ends_at = $3 AND credit_used > 0`,
    [run.owner_email, period.starts_at, period.ends_at],
  )
}

async function processRun(run: Run) {
  try {
    if (!(await eligible(run))) {
      await pool.query(
        `UPDATE control_automation_runs SET status = 'skipped', finished_at = now(),
           lease_until = NULL, error = 'User access or allowance is inactive' WHERE id = $1`,
        [run.run_id],
      )
      return
    }
    const output = run.kind === "email_reminder" ? await sendReminder(run).then(() => "Email sent") : await runAgentTask(run)
    await pool.query(
      `UPDATE control_automation_runs SET status = 'completed', output = $2,
       error = NULL, finished_at = now(), lease_until = NULL WHERE id = $1`,
      [run.run_id, output.slice(0, 20_000)],
    )
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 500) : "Automation failed"
    await pool.query(
      `UPDATE control_automation_runs
       SET status = CASE WHEN attempt >= 3 THEN 'failed' ELSE 'pending' END,
           lease_until = CASE WHEN attempt >= 3 THEN NULL ELSE now() + interval '5 minutes' END,
           finished_at = CASE WHEN attempt >= 3 THEN now() ELSE NULL END,
           error = $2 WHERE id = $1`,
      [run.run_id, message],
    )
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === "GET" && new URL(request.url).pathname === "/health") {
      return Response.json({ status: "ok" })
    }
    if (request.method !== "POST" || new URL(request.url).pathname !== "/cron") {
      return new Response("Not found", { status: 404 })
    }
    const parsed = await parseTriggerDelivery(request)
    if (!parsed.ok) return new Response(parsed.error, { status: parsed.error === "invalid_body" ? 400 : 401 })
    if (parsed.invocation.type !== "schedule") return new Response("Expected schedule trigger", { status: 400 })
    const queued = await enqueueDue()
    const runs = await claimRuns()
    await Promise.all(runs.map(processRun))
    return Response.json({ queued, processed: runs.length })
  },
}
