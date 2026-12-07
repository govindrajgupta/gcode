import Image from "next/image"
import { AuthForm } from "@/components/auth-form"

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  const destination = next?.startsWith("/") && !next.startsWith("//") ? next : "/workspace"
  return <main className="auth-screen"><div className="auth-card"><div className="auth-brand"><Image src="/gcode-logo.png" alt="Gcode" width={52} height={52} /><span>Gcode</span></div><div className="eyebrow">SECURE ACCESS</div><h1>Sign in</h1><p>Use the email approved by your administrator.</p><AuthForm mode="sign-in" next={destination} /></div></main>
}
