import assert from "node:assert/strict"
import { describe, test } from "node:test"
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
    const available = toEntitlement(row())
    assert.equal(available.unlimited, false)
    assert.equal(available.creditLimit, 2)
    assert.equal(available.creditUsed, 1)
    assert.equal(available.creditsRemaining, 1)
    assert.equal(available.active, true)
    const exhausted = toEntitlement(row({ credit_used: 2 }))
    assert.equal(exhausted.unlimited, false)
    assert.equal(exhausted.creditsRemaining, 0)
    assert.equal(exhausted.active, false)
  })

  test("unlimited allowance remains active as usage increases", () => {
    const allowance = toEntitlement(row({ unlimited: true, credit_limit: 0, credit_used: 7 }))
    assert.equal(allowance.unlimited, true)
    assert.equal(allowance.creditLimit, null)
    assert.equal(allowance.creditUsed, 7)
    assert.equal(allowance.creditsRemaining, null)
    assert.equal(allowance.active, true)
  })

  test("unlimited allowance still expires at the end of its period", () => {
    assert.equal(toEntitlement(row({ unlimited: true, credit_limit: 0, ends_at: new Date(Date.now() - 1_000).toISOString() })).active, false)
  })
})
