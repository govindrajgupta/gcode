import { auth } from "@/lib/auth/server"
import { db } from "@/lib/db"

type Identity = { id: string; email: string; emailVerified: boolean }
export type Access = { user: { id: string; email: string }; role: "admin" | "user" }

export function normalizedEmail(value: string) {
  return value.trim().toLowerCase()
}

export async function accessForIdentity(identity: Identity): Promise<Access | null> {
  if (!identity.emailVerified || !identity.id || !identity.email) return null
  const email = normalizedEmail(identity.email)
  const sql = db()

  // Bind a preapproved email to its first verified Neon Auth identity.
  // Once bound, a different account with the same email cannot inherit access.
  const bound = await sql`
    UPDATE control_allowed_users
    SET auth_user_id = ${identity.id}::uuid, updated_at = now()
    WHERE email = ${email} AND enabled = true AND auth_user_id IS NULL
    RETURNING role
  `
  const rows = bound.length
    ? bound
    : await sql`
        SELECT role FROM control_allowed_users
        WHERE email = ${email} AND enabled = true AND auth_user_id = ${identity.id}::uuid
        LIMIT 1
      `
  if (!rows.length) return null
  const role = rows[0].role
  if (role !== "admin" && role !== "user") return null
  return { user: { id: identity.id, email }, role }
}

export async function webAccess(): Promise<Access | null> {
  const { data } = await auth.getSession()
  if (!data?.user) return null
  return accessForIdentity({
    id: data.user.id,
    email: data.user.email,
    emailVerified: data.user.emailVerified === true,
  })
}
