"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { authClient } from "@/lib/auth/client"

export function AuthForm({ mode, next }: { mode: "sign-in" | "sign-up"; next?: string }) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setBusy(true)
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email") ?? "").trim().toLowerCase()
    const password = String(form.get("password") ?? "")
    if (mode === "sign-up") {
      const result = await authClient.signUp.email({
        name: String(form.get("name") ?? "").trim(), email, password,
      })
      setBusy(false)
      if (result.error) return setError(result.error.message ?? "Could not create account")
      window.location.assign(`/auth/verify-email?email=${encodeURIComponent(email)}`)
      return
    }
    const result = await authClient.signIn.email({ email, password })
    setBusy(false)
    if (result.error) return setError(result.error.message ?? "Could not sign in")
    if (result.data?.redirect) return
    window.location.assign(next ?? "/workspace")
  }

  return <form onSubmit={submit} className="stack auth-form">
    {mode === "sign-up" && <><label htmlFor="name">Your name</label><input id="name" name="name" type="text" autoComplete="name" required /></>}
    <label htmlFor="email">Email address</label>
    <input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required />
    <label htmlFor="password">Password</label>
    <input id="password" name="password" type="password" minLength={8} autoComplete={mode === "sign-up" ? "new-password" : "current-password"} required />
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}</button>
    {mode === "sign-in" ? <><p className="auth-switch">New here? <Link href="/auth/sign-up">Create an approved account</Link></p><p className="auth-switch"><Link href="/auth/verify-email">Verify your email</Link></p></> : <p className="auth-switch">Already registered? <Link href="/auth/sign-in">Sign in</Link></p>}
  </form>
}
