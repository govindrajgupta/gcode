import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeAccount } from "../../../services/gcode-account"
import { handlePromptErrors } from "../../../ui/prompt"
import { authenticateOtp } from "./otp"

export default Runtime.handler(Commands.commands.account.commands.status, () =>
  Effect.gen(function* () {
    yield* authenticateOtp
    if (process.exitCode) return
    const current = yield* Effect.tryPromise({
      try: () => GcodeAccount.access(),
      catch: (cause) => (cause instanceof Error ? cause : new Error("Gcode access check failed")),
    })
    const entitlement = current.access.entitlement
    process.stdout.write(`User: ${current.access.user.email}\nRole: ${current.access.role}\n`)
    process.stdout.write(
      entitlement?.active
        ? entitlement.unlimited
          ? `Credits: unlimited (${entitlement.creditUsed} used)\n`
          : `Credits: ${entitlement.creditsRemaining} remaining (${entitlement.creditUsed}/${entitlement.creditLimit} used)\n`
        : "Credits: no active allowance\n",
    )
  }).pipe(handlePromptErrors),
)
