import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.automation.commands.list, () =>
  Effect.gen(function* () {
    const automations = yield* Effect.tryPromise(() => GcodeControl.automationList())
    if (automations.length === 0) {
      process.stdout.write("No automations. Create one with gcode automation create.\n")
      return
    }
    for (const automation of automations) {
      process.stdout.write(
        `${automation.id}\t${automation.enabled ? "on" : "off"}\t${automation.kind}\t${automation.name}\t${automation.nextRunAt ?? "no next run"}\n`,
      )
    }
  }).pipe(handlePromptErrors),
)
