import { createDecipheriv } from "node:crypto"
import { db } from "@/lib/db"

export function encryptionKey() {
  const encoded = process.env.GCODE_ENCRYPTION_KEY
  if (!encoded || !/^[0-9a-f]{64}$/i.test(encoded)) {
    throw new Error("GCODE_ENCRYPTION_KEY must be 64 hex characters")
  }
  return Buffer.from(encoded, "hex")
}

export async function getOpenAIKey(): Promise<string | null> {
  const sql = db()
  const rows = await sql`
    SELECT ciphertext, nonce, auth_tag FROM control_secret_settings
    WHERE name = 'openai_api_key' LIMIT 1
  `
  const row = rows[0]
  if (!row) return null
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.nonce as string, "base64"))
  decipher.setAuthTag(Buffer.from(row.auth_tag as string, "base64"))
  return Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext as string, "base64")),
    decipher.final(),
  ]).toString("utf8")
}
