import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

export default Runtime.handler(Commands.commands.upgrade, () =>
  Effect.sync(() => {
    process.stderr.write("Gcode updates are not configured yet. This build will not install OpenCode releases.\n")
    process.exitCode = 1
  }),
)
