import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

export default Runtime.handler(Commands.commands.uninstall, () =>
  Effect.sync(() => {
    process.stderr.write("Gcode uninstall is not configured yet. Remove this development build manually.\n")
    process.exitCode = 1
  }),
)
