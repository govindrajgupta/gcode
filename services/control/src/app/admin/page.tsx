import Image from "next/image"
import Link from "next/link"
import { redirect } from "next/navigation"
import { allowUser, grantCredits, revokeUser, saveOpenAIKey } from "./actions"
import { webAccess } from "@/lib/access"
import { db } from "@/lib/db"

export const dynamic = "force-dynamic"

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const access = await webAccess()
  if (access?.role !== "admin") redirect("/access-denied")
  const sql = db()
  const users = await sql`
    SELECT a.email, a.role, a.enabled, a.auth_user_id::text AS auth_user_id,
      e.period_kind, e.starts_at, e.ends_at, e.unlimited, e.credit_limit, e.credit_used
    FROM control_allowed_users a
    LEFT JOIN control_entitlements e ON e.email = a.email
    ORDER BY CASE WHEN a.role = 'admin' THEN 0 ELSE 1 END, a.email
    LIMIT 500
  `
  const secrets = await sql`
    SELECT last4, updated_at FROM control_secret_settings WHERE name = 'openai_api_key' LIMIT 1
  `
  const automations = await sql`
    SELECT a.id::text AS id, a.owner_email, a.name, a.kind, a.enabled, a.next_run_at,
      latest.status AS last_status, latest.finished_at AS last_finished_at
    FROM control_automations a
    LEFT JOIN LATERAL (
      SELECT r.status, r.finished_at FROM control_automation_runs r
      WHERE r.automation_id = a.id ORDER BY r.scheduled_for DESC LIMIT 1
    ) latest ON true
    ORDER BY a.created_at DESC LIMIT 20
  `
  const { notice } = await searchParams
  const today = new Date().toISOString().slice(0, 10)

  return <main className="shell">
    <header className="topbar">
      <div className="brand"><Image src="/gcode-logo.png" alt="Gcode" width={38} height={38} /><span>Gcode <small>CONTROL</small></span></div>
      <nav><Link href="/workspace">Workspace</Link><span className="muted">{access.user.email}</span></nav>
    </header>
    <section className="hero">
      <div><div className="eyebrow">ACCESS CONTROL</div><h1>Operator console</h1><p>Approve accounts and assign model credits. Changes to access take effect on the next request.</p></div>
      <div className="hero-stat"><strong>{users.filter((user) => user.enabled === true).length}</strong><span>enabled accounts</span></div>
    </section>
    {notice && <p className="notice" role="status">{notice.replaceAll("-", " ")}</p>}
    <div className="panel-grid">
      <section className="panel">
        <div className="panel-heading"><span className="panel-icon">01</span><h2>Allow an account</h2></div>
        <p>Add an email before its owner signs up. A verified Neon Auth identity is bound on first access.</p>
        <form action={allowUser} className="stack">
          <label htmlFor="allow-email">Email address</label>
          <input id="allow-email" name="email" type="email" placeholder="person@company.com" required />
          <button type="submit">Allow user</button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading"><span className="panel-icon">02</span><h2>Assign credits</h2></div>
        <p>One credit covers one model request. Unlimited removes the credit cap for the selected period. Assigning a new period resets the used count.</p>
        <form action={grantCredits} className="stack">
          <label htmlFor="grant-email">Allowed email</label>
          <input id="grant-email" name="email" type="email" placeholder="person@company.com" required />
          <div className="form-row"><div><label htmlFor="period-kind">Period</label><select id="period-kind" name="periodKind" defaultValue="month"><option value="month">Month</option><option value="year">Year</option><option value="custom">Custom end date</option></select></div><div><label htmlFor="start-date">Start date (UTC)</label><input id="start-date" name="startDate" type="date" defaultValue={today} required /></div></div>
          <div className="form-row"><div><label htmlFor="end-date">Custom end date (inclusive)</label><input id="end-date" name="endDate" type="date" /></div><div><label htmlFor="credit-mode">Credit mode</label><select id="credit-mode" name="creditMode" defaultValue="limited"><option value="limited">Limited</option><option value="unlimited">Unlimited for this period</option></select></div></div>
          <label htmlFor="credit-limit">Credit allowance (limited mode only)</label><input id="credit-limit" name="creditLimit" type="number" min="1" max="1000000000" step="1" placeholder="500" />
          <button type="submit">Assign allowance</button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading"><span className="panel-icon">03</span><h2>OpenAI connection</h2></div>
        <p>The model gateway uses this key on the server. Only its final four characters are shown here.</p>
        <div className="key-status">{secrets[0] ? `Configured ····${String(secrets[0].last4)}` : "No key configured"}</div>
        <form action={saveOpenAIKey} className="stack">
          <label htmlFor="api-key">New OpenAI API key</label>
          <input id="api-key" name="apiKey" type="password" autoComplete="off" placeholder="Paste key to set or rotate" required />
          <button type="submit">Save model key</button>
        </form>
      </section>
    </div>
    <section className="panel roster">
      <div className="panel-heading"><span className="panel-icon">04</span><h2>Accounts</h2></div>
      <div className="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Access</th><th>Credits</th><th>Period</th><th></th></tr></thead><tbody>
        {users.map((user) => <tr key={String(user.email)}>
          <td><strong>{String(user.email)}</strong><small>{user.auth_user_id ? "Identity linked" : "Awaiting first sign-in"}</small></td>
          <td>{String(user.role)}</td>
          <td><span className={user.enabled ? "pill active" : "pill"}>{user.enabled ? "Enabled" : "Revoked"}</span></td>
          <td>{user.credit_limit == null ? "—" : user.unlimited === true ? `Unlimited · ${Number(user.credit_used)} used` : `${Number(user.credit_limit) - Number(user.credit_used)} / ${Number(user.credit_limit)}`}</td>
          <td>{user.starts_at ? `${new Date(user.starts_at as string).toISOString().slice(0, 10)} → ${new Date(user.ends_at as string).toISOString().slice(0, 10)}` : "—"}</td>
          <td>{user.role === "user" && user.enabled && <form action={revokeUser}><input type="hidden" name="email" value={String(user.email)} /><button className="ghost danger" type="submit">Revoke</button></form>}</td>
        </tr>)}
      </tbody></table></div>
    </section>
    <section className="panel roster">
      <div className="panel-heading"><span className="panel-icon">05</span><h2>Scheduled automations</h2></div>
      <p>Recent schedules across approved accounts. Each user manages their own settings in the terminal.</p>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Owner</th><th>Kind</th><th>Enabled</th><th>Next run (UTC)</th><th>Last run</th></tr></thead><tbody>
        {automations.map((item) => <tr key={String(item.id)}>
          <td><strong>{String(item.name)}</strong></td>
          <td>{String(item.owner_email)}</td>
          <td>{String(item.kind)}</td>
          <td><span className={item.enabled ? "pill active" : "pill"}>{item.enabled ? "Enabled" : "Paused"}</span></td>
          <td>{new Date(item.next_run_at as string).toISOString().replace("T", " ").slice(0, 16)}</td>
          <td>{item.last_status ? String(item.last_status) : "—"}</td>
        </tr>)}
        {!automations.length && <tr><td colSpan={6} className="muted">No automations have been scheduled yet.</td></tr>}
      </tbody></table></div>
    </section>
  </main>
}
