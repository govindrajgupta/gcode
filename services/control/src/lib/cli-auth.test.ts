import { describe, expect, test } from "bun:test"
import { toEntitlement } from "./entitlement"

const startsAt = new Date(Date.now() - 60_000).toISOString()
const endsAt = new Date(Date.now() + 60_000).toISOString()

function row(overrides: Record<string, unknown> = {}) {
  return {
    period_kind: "month",
    starts_at: startsAt,
    ends_at: endsAt,
    unlimited: false,
    credit_limit: 2,
    credit_used: 1,
    ...overrides,
  }
}

describe("Gcode credit entitlement", () => {
  test("finite allowance becomes inactive when its credits are exhausted", () => {
    expect(toEntitlement(row())).toMatchObject({ unlimited: false, creditLimit: 2, creditUsed: 1, creditsRemaining: 1, active: true })
    expect(toEntitlement(row({ credit_used: 2 }))).toMatchObject({ unlimited: false, creditsRemaining: 0, active: false })
  })

  test("unlimited allowance remains active as usage increases", () => {
    expect(toEntitlement(row({ unlimited: true, credit_limit: 0, credit_used: 7 }))).toMatchObject({
      unlimited: true, creditLimit: null, creditUsed: 7, creditsRemaining: null, active: true,
    })
  })

  test("unlimited allowance still expires at the end of its period", () => {
    expect(toEntitlement(row({ unlimited: true, credit_limit: 0, ends_at: new Date(Date.now() - 1_000).toISOString() })).active).toBe(false)
  })
})
