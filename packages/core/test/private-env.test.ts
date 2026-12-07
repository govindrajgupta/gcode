import { expect, test } from "bun:test"
import { childProcessEnv, stripPrivateEnv } from "../src/environment/private-env.js"

test("shell and terminal environments omit Gcode login variables", () => {
  expect(
    childProcessEnv({
      PATH: "bin",
      GCODE_API_TOKEN: "secret",
      gcode_user_id: "user-id",
      TERM: "xterm-256color",
      UNUSED: undefined,
    }),
  ).toEqual({ PATH: "bin", TERM: "xterm-256color" })
})

test("command environment keeps unrelated overrides while dropping private values", () => {
  expect(
    stripPrivateEnv({ GCODE_API_TOKEN: "secret", GCODE_USER_ID: "user-id", PATH: undefined, TERM: "dumb" }),
  ).toEqual({
    PATH: undefined,
    TERM: "dumb",
  })
})
