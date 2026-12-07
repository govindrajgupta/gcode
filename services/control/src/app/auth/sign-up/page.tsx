import Image from "next/image"
import { AuthForm } from "@/components/auth-form"

export default function SignUpPage() {
  return <main className="auth-screen"><div className="auth-card"><div className="auth-brand"><Image src="/gcode-logo.png" alt="Gcode" width={52} height={52} /><span>Gcode</span></div><div className="eyebrow">APPROVED ACCOUNTS ONLY</div><h1>Create your account</h1><p>Your administrator must allow your email first. We will send a verification code before you can enter.</p><AuthForm mode="sign-up" /></div></main>
}
