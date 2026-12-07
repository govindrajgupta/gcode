"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { createCipheriv, randomBytes } from "node:crypto"
import { normalizedEmail, webAccess } from "@/lib/access"
import { db } from "@/lib/db"
import { encryptionKey } from "@/lib/openai-key"

async function requireAdmin() {
  const access = await webAccess()
  if (access?.role !== "admin") redirect("/access-denied")
  return access
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254
}

export async function allowUser(formData: FormData) {
  await requireAdmin()
  const raw = formData.get("email")
  const email = typeof raw === "string" ? normalizedEmail(raw) : ""
  if (!validEmail(email)) redirect("/admin?notice=invalid-email")
  const sql = db()
  await sql`
    INSERT INTO control_allowed_users (email, role, enabled)
    VALUES (${email}, 'user', true)
    ON CONFLICT (email) DO UPDATE SET enabled = true, updated_at = now()
    WHERE control_allowed_users.role = 'user'
  `
  revalidatePath("/admin")
  redirect("/admin?notice=user-allowed")
}

export async function revokeUser(formData: FormData) {
  await requireAdmin()
  const raw = formData.get("email")
  const email = typeof raw === "string" ? normalizedEmail(raw) : ""
  if (!validEmail(email)) redirect("/admin?notice=invalid-email")
  const sql = db()
  await sql`
    UPDATE control_allowed_users SET enabled = false, updated_at = now()
    WHERE email = ${email} AND role = 'user'
  `
  revalidatePath("/admin")
  redirect("/admin?notice=user-revoked")
}

export async function grantCredits(formData: FormData) {
  await requireAdmin()
  const emailValue = formData.get("email")
  const periodValue = formData.get("periodKind")
  const startValue = formData.get("startDate")
  const endValue = formData.get("endDate")
  const creditValue = formData.get("creditLimit")
  const modeValue = formData.get("creditMode")
  const email = typeof emailValue === "string" ? normalizedEmail(emailValue) : ""
  if (!validEmail(email) || (periodValue !== "month" && periodValue !== "year" && periodValue !== "custom")) {
    redirect("/admin?notice=invalid-grant")
  }
  if (typeof startValue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(startValue)) {
    redirect("/admin?notice=invalid-grant")
  }
  const startsAt = new Date(`${startValue}T00:00:00.000Z`)
  if (Number.isNaN(startsAt.getTime()) || startsAt.toISOString().slice(0, 10) !== startValue) {
    redirect("/admin?notice=invalid-grant")
  }
  const endsAt = new Date(startsAt)
  if (periodValue === "month") endsAt.setUTCMonth(endsAt.getUTCMonth() + 1)
  if (periodValue === "year") endsAt.setUTCFullYear(endsAt.getUTCFullYear() + 1)
  if (periodValue === "custom") {
    if (typeof endValue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(endValue)) {
      redirect("/admin?notice=invalid-grant")
    }
    const customEnd = new Date(`${endValue}T00:00:00.000Z`)
    if (Number.isNaN(customEnd.getTime()) || customEnd.toISOString().slice(0, 10) !== endValue) {
      redirect("/admin?notice=invalid-grant")
    }
    customEnd.setUTCDate(customEnd.getUTCDate() + 1)
    endsAt.setTime(customEnd.getTime())
  }
  const unlimited = modeValue === "unlimited"
  const creditLimit = unlimited ? 0 : typeof creditValue === "string" && creditValue.trim() ? Number(creditValue) : NaN
  if ((modeValue !== "limited" && modeValue !== "unlimited") || endsAt <= startsAt ||
    !Number.isSafeInteger(creditLimit) || creditLimit < 0 || (!unlimited && creditLimit < 1) || creditLimit > 1_000_000_000) {
    redirect("/admin?notice=invalid-grant")
  }
  const sql = db()
  const rows = await sql`
    INSERT INTO control_entitlements (email, period_kind, starts_at, ends_at, unlimited, credit_limit, credit_used)
    SELECT ${email}, ${periodValue}, ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${unlimited}, ${creditLimit}, 0
    FROM control_allowed_users WHERE email = ${email} AND enabled = true
    ON CONFLICT (email) DO UPDATE SET
      period_kind = EXCLUDED.period_kind,
      starts_at = EXCLUDED.starts_at,
      ends_at = EXCLUDED.ends_at,
      unlimited = EXCLUDED.unlimited,
      credit_limit = EXCLUDED.credit_limit,
      credit_used = 0,
      updated_at = now()
    RETURNING email
  `
  if (!rows.length) redirect("/admin?notice=user-missing")
  revalidatePath("/admin")
  redirect("/admin?notice=credits-granted")
}

export async function saveOpenAIKey(formData: FormData) {
  await requireAdmin()
  const value = formData.get("apiKey")
  if (typeof value !== "string") redirect("/admin?notice=invalid-key")
  const apiKey = value.trim()
  if (apiKey.length < 20 || apiKey.length > 500 || /\s/.test(apiKey)) redirect("/admin?notice=invalid-key")
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce)
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()])
  const sql = db()
  await sql`
    INSERT INTO control_secret_settings (name, ciphertext, nonce, auth_tag, last4)
    VALUES ('openai_api_key', ${ciphertext.toString("base64")}, ${nonce.toString("base64")},
      ${cipher.getAuthTag().toString("base64")}, ${apiKey.slice(-4)})
    ON CONFLICT (name) DO UPDATE SET
      ciphertext = EXCLUDED.ciphertext,
      nonce = EXCLUDED.nonce,
      auth_tag = EXCLUDED.auth_tag,
      last4 = EXCLUDED.last4,
      updated_at = now()
  `
  revalidatePath("/admin")
  redirect("/admin?notice=model-key-saved")
}
