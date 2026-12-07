import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeAccount } from "../../../services/gcode-account"
import { handlePromptErrors } from "../../../ui/prompt"
import { authenticateOtp } from "./otp"

export default Runtime.handler(Commands.commands.account.commands.login, () =>
  Effect.gen(function* () {
    yield* authenticateOtp
    if (process.exitCode) return
    const current = yield* Effect.tryPromise({
      try: () => GcodeAccount.access(),
      catch: (cause) => (cause instanceof Error ? cause : new Error("Gcode access check failed")),
    })
    process.stdout.write(`Signed in as ${current.access.user.email} for this launch.\n`)
    if (current.access.entitlement?.active !== true)
      process.stdout.write("An admin must assign active credits before you can use the terminal.\n")
  }).pipe(handlePromptErrors),
)
