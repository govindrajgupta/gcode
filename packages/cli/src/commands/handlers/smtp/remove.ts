import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.smtp.commands.remove, () =>
  Effect.gen(function* () {
    yield* Effect.tryPromise(() => GcodeControl.smtpRemove())
    process.stdout.write("SMTP settings removed. Email reminders are disabled.\n")
  }).pipe(handlePromptErrors),
)
