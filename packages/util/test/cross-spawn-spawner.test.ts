import { expect, test } from "bun:test"
import { ChildProcess } from "effect/process"
import { spawnEnvironment } from "../src/cross-spawn-spawner.js"

test("local children never inherit or explicitly receive Gcode credentials", () => {
  const inherited = { PATH: "bin", GCODE_API_TOKEN: "parent-token", GCODE_USER_ID: "parent-user" }
  const command = ChildProcess.make("example", [], {
    extendEnv: true,
    env: { TERM: "xterm", GCODE_API_TOKEN: "explicit-token", gcode_user_id: "explicit-user" },
  })

  expect(spawnEnvironment(command.options, inherited)).toEqual({ PATH: "bin", TERM: "xterm" })
  expect(spawnEnvironment(ChildProcess.make("example").options, inherited)).toEqual({ PATH: "bin" })
})
