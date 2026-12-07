import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.smtp.commands.status, () =>
  Effect.gen(function* () {
    const current = yield* Effect.tryPromise(() => GcodeControl.smtpStatus())
    if (!current) {
      process.stdout.write("SMTP is not configured. Run gcode smtp setup.\n")
      return
    }
    process.stdout.write(
      `SMTP: ${current.enabled ? "enabled" : "disabled"}\nHost: ${current.host}:${current.port}\nTLS: ${current.secure ? "implicit" : "STARTTLS"}\nUsername: ${current.username}\nFrom: ${current.fromEmail}\nUpdated: ${current.updatedAt}\n`,
    )
  }).pipe(handlePromptErrors),
)
