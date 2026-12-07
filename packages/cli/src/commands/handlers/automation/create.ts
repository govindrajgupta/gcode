import { text } from "@clack/prompts"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { GcodeControl } from "../../../services/gcode-control"
import { handlePromptErrors, prompt, requireInteractive } from "../../../ui/prompt"

export default Runtime.handler(Commands.commands.automation.commands.create, (input) =>
  Effect.gen(function* () {
    const name = input.name.trim()
    if (!name) return yield* Effect.fail(new Error("Automation name is required"))
    const cron = Option.getOrUndefined(input.cron) ??
      (yield* requireInteractive("Provide --cron when there is no interactive terminal").pipe(
        Effect.andThen(prompt<string>(() => text({ message: "Cron schedule", initialValue: "0 9 * * *" }))),
      ))
    const timezone = Option.getOrUndefined(input.timezone) ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!timezone || !cron.trim()) return yield* Effect.fail(new Error("Cron schedule and time zone are required"))
    if (input.kind === "email_reminder") {
      const recipientEmail = Option.getOrUndefined(input.recipientEmail) ??
        (yield* requireInteractive("Provide --recipient-email when there is no interactive terminal").pipe(
          Effect.andThen(prompt<string>(() => text({ message: "Recipient email" }))),
        ))
      const subject = Option.getOrUndefined(input.subject) ??
        (yield* requireInteractive("Provide --subject when there is no interactive terminal").pipe(
          Effect.andThen(prompt<string>(() => text({ message: "Email subject" }))),
        ))
      const body = Option.getOrUndefined(input.body) ??
        (yield* requireInteractive("Provide --body when there is no interactive terminal").pipe(
          Effect.andThen(prompt<string>(() => text({ message: "Email message" }))),
        ))
      if (!/^\S+@\S+\.\S+$/.test(recipientEmail.trim()) || !subject.trim() || !body.trim())
        return yield* Effect.fail(new Error("Recipient email, subject, and body are required"))
      const automation = yield* Effect.tryPromise(() =>
        GcodeControl.automationCreate({
          name,
          kind: input.kind,
          cron: cron.trim(),
          timezone,
          recipientEmail: recipientEmail.trim(),
          subject: subject.trim(),
          body: body.trim(),
        }),
      )
      process.stdout.write(`Created email reminder ${automation.name} (${automation.id}).\n`)
      return
    }
    const taskPrompt = Option.getOrUndefined(input.taskPrompt) ??
      (yield* requireInteractive("Provide --task-prompt when there is no interactive terminal").pipe(
        Effect.andThen(prompt<string>(() => text({ message: "Agent task" }))),
      ))
    if (!taskPrompt.trim()) return yield* Effect.fail(new Error("Agent task prompt is required"))
    const automation = yield* Effect.tryPromise(() =>
      GcodeControl.automationCreate({ name, kind: input.kind, cron: cron.trim(), timezone, taskPrompt: taskPrompt.trim() }),
    )
    process.stdout.write(`Created agent task ${automation.name} (${automation.id}).\n`)
  }).pipe(handlePromptErrors),
)
