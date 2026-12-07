import { mkdir, readdir, rmdir } from "node:fs/promises"
import path from "node:path"
import { Effect, Exit, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { handlePromptErrors } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.app.commands.create, (input) =>
  Effect.gen(function* () {
    const request = input.prompt.join(" ").trim()
    if (!request) return yield* Effect.fail(new Error("Describe the app to create"))
    const original = process.cwd()
    const directory = path.resolve(
      original,
      Option.getOrUndefined(input.directory) ?? `gcode-app-${new Date().toISOString().replace(/[:.]/g, "-")}`,
    )
    yield* Effect.tryPromise(() => mkdir(directory))
    process.stdout.write(`Creating app in ${directory}\n`)
    const result = yield* Effect.gen(function* () {
      process.chdir(directory)
      const { ServerConnection } = yield* Effect.promise(() => import("../../../services/server-connection"))
      const server = yield* ServerConnection.resolve({ standalone: true })
      const { runNonInteractive } = yield* Effect.promise(() => import("../../../run/run"))
      let failure: Error | undefined
      yield* Effect.callback<void>((resume) => {
        const controller = new AbortController()
        const done = runNonInteractive(
          {
            server,
            message: [
              `Build a complete, runnable standalone application in this workspace. Keep all generated files inside ${directory}. Include a README with local setup and run instructions. Do not deploy or connect production services. User request: ${request}`,
            ],
            format: "default",
            file: [],
            model: Option.getOrUndefined(input.model),
            auto: true,
          },
          controller.signal,
        ).then(
          () => resume(Effect.void),
          (error) => {
            failure = error instanceof Error ? error : new Error("App generation failed")
            resume(Effect.void)
          },
        )
        return Effect.promise(() => {
          controller.abort()
          return done
        })
      })
      if (failure) return yield* Effect.fail(failure)
    }).pipe(Effect.ensuring(Effect.sync(() => process.chdir(original))), Effect.exit)
    const files = yield* Effect.tryPromise(() => readdir(directory))
    if (files.length === 0) {
      yield* Effect.tryPromise(() => rmdir(directory))
      process.stderr.write("No app files were created. Empty workspace removed.\n")
      process.exitCode = 1
    }
    if (Exit.isFailure(result)) return yield* Effect.failCause(result.cause)
    if (process.exitCode) {
      if (files.length > 0) process.stderr.write(`App generation failed. Partial files remain in ${directory}\n`)
      return
    }
    process.stdout.write(`App created in ${directory}\n`)
  }).pipe(handlePromptErrors),
)
