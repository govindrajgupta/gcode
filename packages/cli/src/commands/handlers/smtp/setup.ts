import { confirm, password, text } from "@clack/prompts"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors, prompt, requireInteractive } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.smtp.commands.setup, () =>
  Effect.gen(function* () {
    yield* requireInteractive("SMTP setup requires an interactive terminal so the password stays hidden")
    const current = yield* Effect.tryPromise(() => GcodeControl.smtpStatus())
    const host = yield* prompt<string>(() =>
      text({ message: "SMTP host", initialValue: current?.host, validate: (value) => (!value?.trim() ? "Required" : undefined) }),
    )
    const port = yield* prompt<string>(() =>
      text({
        message: "SMTP port",
        initialValue: String(current?.port ?? 587),
        validate: (value) => {
          const port = Number(value)
          return !Number.isInteger(port) || port < 1 || port > 65535 ? "Enter a port from 1 to 65535" : undefined
        },
      }),
    )
    const secure = yield* prompt<boolean>(() =>
      confirm({ message: "Use implicit TLS (usually port 465)?", initialValue: current?.secure ?? false }),
    )
    const username = yield* prompt<string>(() =>
      text({ message: "SMTP username", initialValue: current?.username, validate: (value) => (!value?.trim() ? "Required" : undefined) }),
    )
    const fromEmail = yield* prompt<string>(() =>
      text({
        message: "From email address",
        initialValue: current?.fromEmail,
        validate: (value) => (!/^\S+@\S+\.\S+$/.test(value?.trim() ?? "") ? "Enter a valid email address" : undefined),
      }),
    )
    const secret = yield* prompt<string>(() =>
      password({
        message: current ? "SMTP password (leave blank to keep saved password)" : "SMTP password",
        validate: (value) => (!current && !value ? "Required" : undefined),
      }),
    )
    const enabled = yield* prompt<boolean>(() =>
      confirm({ message: "Enable email reminders?", initialValue: current?.enabled ?? true }),
    )
    yield* Effect.tryPromise(() =>
      GcodeControl.smtpSetup({
        host: host.trim(),
        port: Number(port),
        secure,
        username: username.trim(),
        fromEmail: fromEmail.trim(),
        enabled,
        ...(secret ? { password: secret } : {}),
      }),
    )
    process.stdout.write("SMTP settings saved. The password is stored by the Gcode control service.\n")
  }).pipe(handlePromptErrors),
)
