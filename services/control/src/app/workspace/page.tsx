import Image from "next/image"
import Link from "next/link"
import { redirect } from "next/navigation"
import { webAccess } from "@/lib/access"
import { entitlementForEmail } from "@/lib/cli-auth"

export const dynamic = "force-dynamic"

export default async function WorkspacePage() {
  const access = await webAccess()
  if (!access) redirect("/access-denied")
  const entitlement = await entitlementForEmail(access.user.email)
  return <main className="shell">
    <header className="topbar"><div className="brand"><Image src="/gcode-logo.png" alt="Gcode" width={38} height={38} /><span>Gcode <small>WORKSPACE</small></span></div><nav>{access.role === "admin" && <Link href="/admin">Admin</Link>}<span className="muted">{access.user.email}</span></nav></header>
    <section className="hero"><div><div className="eyebrow">ACCOUNT READY</div><h1>Welcome to Gcode</h1><p>Your account is approved. The Gcode terminal emails a fresh six-digit code each time you open it.</p></div></section>
    <div className="panel-grid"><section className="panel"><div className="panel-heading"><span className="panel-icon">01</span><h2>Model allowance</h2></div>
      {entitlement ? <><div className="balance">{entitlement.unlimited ? "Unlimited" : entitlement.creditsRemaining}<span>{entitlement.unlimited ? " credits" : " credits remaining"}</span></div><p>{entitlement.periodKind} period · {entitlement.startsAt.slice(0, 10)} to {entitlement.endsAt.slice(0, 10)}</p><span className={entitlement.active ? "pill active" : "pill"}>{entitlement.active ? "Active" : "Inactive"}</span></> : <p>No allowance is assigned yet. Ask your administrator to grant credits.</p>}
    </section><section className="panel"><div className="panel-heading"><span className="panel-icon">02</span><h2>Terminal sign-in</h2></div><p>Run <code>gcode</code>, enter your approved email, then type the six-digit code sent to that inbox. The terminal session expires after two hours.</p></section></div>
  </main>
}
