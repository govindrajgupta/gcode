import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.automation.commands.runs, (input) =>
  Effect.gen(function* () {
    const runs = yield* Effect.tryPromise(() => GcodeControl.automationRuns(input.id, input.limit))
    if (runs.length === 0) {
      process.stdout.write("No runs yet.\n")
      return
    }
    for (const run of runs) {
      process.stdout.write(`${run.id}\t${run.status}\t${run.scheduledFor}\tattempt ${run.attempt}\n`)
    }
  }).pipe(handlePromptErrors),
)
