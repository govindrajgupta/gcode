# Gcode Control

The control service is the web admin panel and API for the Gcode terminal. It uses Neon Managed Better Auth for identity and email OTP delivery, and Neon Postgres for an email allowlist, short-lived CLI tokens, and manually assigned credit allowances. It is a separate Next.js workspace under `services/control`.

## Local setup

1. Use the dedicated Neon project for Gcode. Enable Managed Better Auth with email/password, required email verification, and OTP verification. Keep localhost allowed during local development.
2. Copy `.env.example` to `.env.local`. Fill `DATABASE_URL` with the **pooled** connection string, `NEON_AUTH_BASE_URL`, a random `NEON_AUTH_COOKIE_SECRET` of at least 32 characters, `APP_BASE_URL`, and a separate random 32-byte hex `GCODE_ENCRYPTION_KEY`. Do not commit `.env.local`.
3. Apply `migrations/0001_allowed_users.sql`, then `../automation-worker/migrations/0002_automations.sql`, then `migrations/0003_cli_email_otp.sql`, then `migrations/0004_unlimited_credits.sql`, to the dedicated project using a **direct** database connection. These create the control, SMTP, automation, and OTP tables and preapprove `govind@enxtai.com` as the only admin. They do not create an Auth user or grant model credits. Migration 0003 revokes old device tokens; migration 0004 allows the admin to grant unlimited credits for a selected period.
4. From the repository root, run `bun install`. From this directory, run `bun dev` and open `http://localhost:3000/auth/sign-up`. The first admin must sign up as the preapproved email and verify its email with the OTP. Other emails need admin approval before signup.

Set `APP_BASE_URL` to the deployed HTTPS origin before exposing the service to other users. Add that origin to Neon Auth trusted domains. Use production email delivery rather than Neon's shared test sender for a launch.

## Admin flow

The admin panel at `/admin` allows the verified admin to:

- Approve or revoke user emails. Revocation blocks the next API request and terminal access check.
- Grant a month, year, or custom period with a credit limit. A new grant resets that user's used count. The initial rule is **one credit per model request**; it is a manual usage cap, not payment processing.
- Store or rotate an OpenAI API key. The key is encrypted using AES-256-GCM before being written to Neon. The page shows only the final four characters. `GCODE_ENCRYPTION_KEY` is held separately in the server environment; losing it makes the saved key undecryptable.

The app requires a verified Neon Auth email. On first access, the allowlist row binds to that Auth user ID. Later requests must match both the normalized email and the bound ID. Every protected page, server action, and CLI access check enforces the allowlist on the server.

## Terminal email OTP sign-in

Each `gcode` launch prompts for an approved email address and sends a fresh six-digit code through Neon Managed Auth. The terminal keeps the resulting token in memory only:

1. `POST /api/cli/otp/start` with `{email}` returns HTTP 201 with `{challengeToken, expiresAt}`. Only enabled allowlist emails receive a code. Start is limited to one send per minute and three sends per 15 minutes for each email.
2. `POST /api/cli/otp/verify` with `{challengeToken, otp}` returns HTTP 200 with `{token, tokenType: "Bearer", expiresAt, user, entitlement}` after Neon validates the six-digit code. A challenge expires after five minutes, allows five verification attempts, and issues at most one token. Invalid codes return 401; used or expired challenges return 410.
3. The terminal sends `Authorization: Bearer <token>` to `GET /api/cli/access`. HTTP 200 returns `{user, role, entitlement}`; 401 means missing/invalid/expired token, and 403 means the linked identity has lost access. The entitlement has `periodKind`, ISO UTC `startsAt`/`endsAt`, `unlimited`, `creditLimit`, `creditUsed`, `creditsRemaining`, and `active`. For unlimited periods, `creditLimit` and `creditsRemaining` are `null`; `creditUsed` still counts requests. Model work requires `entitlement.active === true`.
4. `POST /api/cli/token/revoke` with the bearer token signs that terminal out. Tokens expire after two hours. The database stores only SHA-256 token hashes. Existing device token routes are removed and old device tokens are rejected.

The model proxy can import `authenticateCliBearer`, `consumeCredit`, and `refundCredit` from `src/lib/cli-auth.ts`, and `getOpenAIKey` from `src/lib/openai-key.ts`. `consumeCredit(email, userId)` atomically reserves one credit for the active period only while that verified identity remains allowed. It returns the period details or `null` if there is no remaining allowance. `refundCredit(email, startsAt, endsAt)` returns a credit only if that exact period is still current.

The OpenAI-compatible gateway is `POST /api/v1/chat/completions`. It accepts the terminal's bearer token and requires an active entitlement. The admin's encrypted OpenAI key stays on the server. Set `GCODE_OPENAI_MODEL` to the model the gateway should use; clients cannot select a different model through the request body. The prototype reserves **one credit per model request**, accepts text-only messages, caps request bodies at 128 KiB and output at 4,096 tokens, and returns a credit on an immediate OpenAI connection or HTTP failure. It passes through streamed responses.

## Scheduled automations and SMTP

Every automation and SMTP account belongs to the bound Neon Auth user ID. The terminal uses the same bearer token as `/api/cli/access`. These routes require verified allowlist access **and an active credit entitlement**:

| Route | Purpose |
| --- | --- |
| `GET /api/cli/smtp` | Returns `{smtp:null}` or SMTP metadata without the password. |
| `PUT /api/cli/smtp` | Saves `{host,port,secure,username,fromEmail,password?,enabled?}`. Password is required on first setup and optional on an update. |
| `DELETE /api/cli/smtp` | Removes the user's SMTP settings and pauses their email reminders. Returns 204. |
| `GET /api/cli/automations` | Returns `{automations:[...]}` for that user. |
| `POST /api/cli/automations` | Creates a schedule and returns `{automation}` with status 201. |
| `PATCH /api/cli/automations/{id}` | Accepts `{enabled:boolean}` and returns `{automation}`. Re-enabling computes a fresh next run. |
| `GET /api/cli/automations/{id}/runs?limit=20` | Returns `{runs:[...]}` for that user's automation. |

Create an email reminder with `{name,kind:"email_reminder",cron:"0 9 * * *",timezone:"Asia/Kolkata",recipientEmail,subject,body}` after configuring SMTP. Create an agent task with `{name,kind:"agent_task",cron,timezone,taskPrompt}`. The current API accepts **once-daily** five-field cron schedules (`minute hour * * *`). `nextRunAt` and run timestamps are ISO UTC strings. Per-user lists are capped at 50 automations; runs default to 20 and cap at 100. The admin panel shows recent automation and run status across users.

SMTP passwords use AES-256-GCM with a random 12-byte nonce and the same separate server `GCODE_ENCRYPTION_KEY` used for the OpenAI key. Neon stores base64 ciphertext, nonce, and authentication tag, and the API never returns the password. SMTP hosts must be public DNS names with public resolved addresses; ports 465 (TLS) or 587/2525 (STARTTLS) are allowed. The worker re-resolves and validates the address at send time and requires TLS to protect against DNS rebinding and a later host change. These API routes only configure and inspect jobs; the separate worker sends messages and runs agent tasks. See [the worker guide](../automation-worker/README.md).

## Production notes

- Keep `DATABASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `GCODE_ENCRYPTION_KEY`, and the model key on the server only.
- Add an ingress IP rate limit to the public OTP routes before launch. The app already enforces per-email send limits and per-challenge verification limits in Neon.
- The local terminal client is open source. Access to your paid model gateway is enforced by the server's token, allowlist, and allowance checks.
- Payments and automatic credit grants are intentionally not wired yet.
