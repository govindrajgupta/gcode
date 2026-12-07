import Image from "next/image"
import { VerifyEmailForm } from "@/components/verify-email-form"

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email } = await searchParams
  return <main className="auth-screen"><div className="auth-card"><div className="auth-brand"><Image src="/gcode-logo.png" alt="Gcode" width={52} height={52} /><span>Gcode</span></div><div className="eyebrow">VERIFY IDENTITY</div><h1>Check your email</h1><p>Enter the code sent by Neon Auth. Access is granted only after this email is verified.</p><VerifyEmailForm initialEmail={email ?? ""} /></div></main>
}
