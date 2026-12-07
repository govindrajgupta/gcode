export type Entitlement = {
  periodKind: "month" | "year" | "custom"
  startsAt: string
  endsAt: string
  unlimited: boolean
  creditLimit: number | null
  creditUsed: number
  creditsRemaining: number | null
  active: boolean
}

export function toEntitlement(row: Record<string, unknown>): Entitlement {
  const startsAt = new Date(row.starts_at as string).toISOString()
  const endsAt = new Date(row.ends_at as string).toISOString()
  const unlimited = row.unlimited === true
  const numericCreditLimit = Number(row.credit_limit)
  const creditLimit = unlimited ? null : numericCreditLimit
  const creditUsed = Number(row.credit_used)
  const creditsRemaining = unlimited ? null : Math.max(0, numericCreditLimit - creditUsed)
  const now = Date.now()
  return {
    periodKind: row.period_kind as Entitlement["periodKind"],
    startsAt,
    endsAt,
    unlimited,
    creditLimit,
    creditUsed,
    creditsRemaining,
    active: now >= Date.parse(startsAt) && now < Date.parse(endsAt) && (unlimited || (creditsRemaining ?? 0) > 0),
  }
}
