import Image from "next/image"
import Link from "next/link"

export default function AccessDeniedPage() {
  return <main className="auth-screen"><div className="auth-card"><div className="auth-brand"><Image src="/gcode-logo.png" alt="Gcode" width={52} height={52} /><span>Gcode</span></div><div className="eyebrow">ACCESS REQUIRED</div><h1>Account not approved</h1><p>Your email must be verified and added by an administrator before you can use Gcode. If you were just approved, sign in again.</p><Link className="button-link" href="/auth/sign-in">Back to sign in</Link></div></main>
}
