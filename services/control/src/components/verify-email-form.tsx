"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { authClient } from "@/lib/auth/client"

export function VerifyEmailForm({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage("")
    const form = new FormData(event.currentTarget)
    const result = await authClient.emailOtp.verifyEmail({ email: email.trim().toLowerCase(), otp: String(form.get("otp") ?? "").trim() })
    setBusy(false)
    if (result.error) return setMessage(result.error.message ?? "Verification failed")
    window.location.assign("/workspace")
  }

  async function resend() {
    setBusy(true)
    setMessage("")
    const result = await authClient.emailOtp.sendVerificationOtp({ email: email.trim().toLowerCase(), type: "email-verification" })
    setBusy(false)
    setMessage(result.error ? result.error.message ?? "Could not send code" : "A fresh code was sent to your email.")
  }

  return <form onSubmit={verify} className="stack auth-form">
    <label htmlFor="email">Email address</label><input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
    <label htmlFor="otp">Verification code</label><input id="otp" name="otp" type="text" inputMode="numeric" autoComplete="one-time-code" minLength={4} required />
    {message && <p className="notice" role="status">{message}</p>}
    <button type="submit" disabled={busy}>{busy ? "Please wait…" : "Verify email"}</button>
    <button className="ghost" type="button" onClick={resend} disabled={busy || !email}>Send a new code</button>
    <p className="auth-switch"><Link href="/auth/sign-in">Back to sign in</Link></p>
  </form>
}
