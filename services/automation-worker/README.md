# Gcode cloud automations

This service runs scheduled tasks in a Neon Function. The terminal may be closed and the user's computer may be off. A Neon schedule trigger calls `/cron` every minute; the worker finds due jobs using their configured IANA timezones, claims each run in Postgres, and records its outcome. The trigger delivery is authenticated with `parseTriggerDelivery`.

The Gcode Neon project is `terminal-control` (`plain-dew-22838549`), branch `main` (`br-purple-silence-bitu0669`). The function slug is `gcodeworker` and the trigger is `Gcode automation dispatcher`, with UTC schedule `* * * * *`. The worker endpoint is [the Neon Function](https://br-purple-silence-bitu0669-gcodeworker.compute.c-5.ap-southeast-1.aws.neon.tech/). The function and trigger were deployed on 2026-12-07. Do not call `/cron` directly: it accepts only Neon trigger deliveries.

## Database and secrets

Apply [`0002_automations.sql`](migrations/0002_automations.sql) after the control service's [`0001_allowed_users.sql`](../control/migrations/0001_allowed_users.sql). The migration creates per-user encrypted SMTP settings, schedules, and run history. It has already been applied to the project above.

The function receives `DATABASE_URL` from Neon. Set `GCODE_ENCRYPTION_KEY` in the function's write-only environment to **the same 64-hex-character key** used by the control app. Set `GCODE_OPENAI_MODEL` to the server-selected OpenAI model. Do not set a user's SMTP password in the function environment; the terminal submits it to the control API, which encrypts it before writing to Neon. The function decrypts it only for a due reminder. Losing or changing the encryption key makes previously saved SMTP passwords and the admin OpenAI key unreadable.

The worker validates each SMTP hostname against public DNS addresses on every send and connects to one validated IP with TLS certificate validation against the hostname. Ports 465, 587, and 2525 are supported. A reminder is skipped when its owner is no longer verified, allowed, within an active allowance, or has no remaining allowance. Agent tasks reserve one credit before calling the admin-configured OpenAI API key and store their text output in the run history. SMTP reminders require active access but do not consume model credits.

## Build and operational limits

From the repository root, run `bun install`. From this directory, run `bun run typecheck` and `bun run build`. The build produces a bundled `dist/index.mjs` for a Neon Function ZIP. Deploy the ZIP with the Neon Functions API or CLI, preserving the two function environment variables and the schedule trigger. The live function was verified as an active completed deployment, and Neon function logs show scheduled invocations.

The first version accepts once-daily `minute hour * * *` schedules through the control API. Runs retry up to three times after a transient failure. A response or email may be repeated if an execution dies after the external request succeeds but before Postgres records completion; SMTP includes a stable `Message-ID` to help mail servers suppress duplicates. Cloud agent tasks can use the prompt and model only; they have no access to a user's local project, terminal, or files. AI-generated standalone apps are created by the local Gcode terminal.
