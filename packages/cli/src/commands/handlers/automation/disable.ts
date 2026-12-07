import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.automation.commands.disable, (input) =>
  Effect.gen(function* () {
    const automation = yield* Effect.tryPromise(() => GcodeControl.automationEnabled(input.id, false))
    process.stdout.write(`Disabled ${automation.name} (${automation.id}).\n`)
  }).pipe(handlePromptErrors),
)
