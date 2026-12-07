import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeAccount } from "../../../services/gcode-account"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.account.commands.logout, () =>
  Effect.gen(function* () {
    const result = yield* Effect.tryPromise({
      try: () => GcodeAccount.logout(),
      catch: (cause) => (cause instanceof Error ? cause : new Error("Gcode sign-out failed")),
    })
    if (!result.signedIn) {
      process.stdout.write("No active Gcode session. Any legacy saved sign-in was removed.\n")
      return
    }
    process.stdout.write(
      result.revoked
        ? "Signed out.\n"
        : "Local sign-in removed. Remote token revocation could not be confirmed.\n",
    )
  }).pipe(handlePromptErrors),
)
