import { password, text } from "@clack/prompts"
import { Effect } from "effect"
import { GcodeAccount } from "../../../services/gcode-account"
import { handlePromptErrors, prompt, requireInteractive } from "../../../ui/prompt"

export const authenticateOtp = Effect.gen(function* () {
  yield* requireInteractive("Gcode sign-in requires an interactive terminal")
  const email = yield* prompt<string>(() =>
    text({
      message: "Gcode account email",
      validate: (value) => (!/^\S+@\S+\.\S+$/.test(value?.trim() ?? "") ? "Enter a valid email address" : undefined),
    }),
  )
  process.stdout.write("Sending sign-in code. The service may take up to 90 seconds to wake after idle.\n")
  yield* Effect.tryPromise({ try: (signal) => GcodeAccount.startOtp(email.trim(), signal), catch: (cause) => cause }).pipe(
    Effect.flatMap((challenge) =>
      Effect.gen(function* () {
        process.stdout.write(`A six-digit code was sent to ${email.trim()}.\n`)
        const otp = yield* prompt<string>(() =>
          password({
            message: "Six-digit sign-in code",
            validate: (value) => (!/^\d{6}$/.test(value ?? "") ? "Enter exactly six digits" : undefined),
          }),
        )
        yield* Effect.tryPromise({
          try: (signal) => GcodeAccount.verifyOtp(challenge.challengeToken, otp, signal),
          catch: (cause) => cause,
        })
      }),
    ),
  )
  process.stdout.write("Gcode sign-in verified for this launch.\n")
}).pipe(handlePromptErrors)
