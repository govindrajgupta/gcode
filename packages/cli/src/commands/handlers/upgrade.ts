import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

export default Runtime.handler(Commands.commands.upgrade, () =>
  Effect.sync(() => {
    process.stderr.write("Gcode updates are installed by the Gcode launcher. Close and reopen gcode to update.\n")
    process.exitCode = 1
  }),
)
