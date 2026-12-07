<p align="center"><img src="services/control/public/gcode-logo.png" width="132" alt="Gcode logo"></p>

# Gcode

Gcode is a colorful terminal coding agent built from the MIT-licensed [OpenCode](https://github.com/anomalyco/opencode) source. It has its own account access, manual credits, local memory, and cloud automations. The original license is preserved in [LICENSE](LICENSE); the original project README is available at [UPSTREAM_README.md](UPSTREAM_README.md). Gcode is an independent project.

## Install

After the first Gcode release is published, one command installs it and its prerequisites. The installed `gcode` launcher checks for Gcode updates on every start and runs the new version after downloading it. It can start the previous version when offline. See [install options and details](installers/README.md).

Windows PowerShell:

```powershell
irm https://raw.githubusercontent.com/govindrajgupta/gcode/main/installers/install.ps1 | iex
```

Linux or macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/govindrajgupta/gcode/main/installers/install.sh | sh
```

On every interactive launch, Gcode asks for an approved email address and a fresh six-digit code sent by Neon Auth. Only the superadmin can approve users and assign a month, year, or custom credit allowance. The default model uses an OpenAI API key stored by the superadmin in the Gcode control panel; the key never ships in the terminal client.

## Features

- Futuristic, animated, colorful terminal interface with an original Gcode logo.
- Per-user local project and conversation history, with persistent user and project facts across chats.
- `gcode app create "<description>"` builds a standalone app in a new local workspace.
- `gcode smtp setup` configures the signed-in user's encrypted SMTP account; `gcode automation create` schedules a daily email reminder or text-based agent task. A Neon Function runs jobs in the cloud while the user's computer is off.
- Admin panel for the email allowlist, manual credit periods, usage, OpenAI key, and automation status.

## Development

Use Bun 1.4.4. Run `bun install --frozen-lockfile` from the repository root. The Next.js control app lives in [services/control](services/control/README.md); the Neon worker lives in [services/automation-worker](services/automation-worker/README.md). Copy `services/control/.env.example` to `.env.local`, add server-only secrets, and apply migrations `0001`, `0002`, and `0003` in order. Run the control app with `bun --cwd services/control dev`. For local CLI development, set `GCODE_CONTROL_URL=http://localhost:3000` and run `bun --cwd packages/cli dev`.

The cloud function and its every-minute schedule are already deployed to the dedicated Gcode Neon project. The control panel hosting and custom domain are configured in [render.yaml](render.yaml). Production email delivery for login codes needs the owner's SMTP provider; individual reminder SMTP accounts are configured by users later through the terminal.

## License

MIT. Keep the [original license notice](LICENSE) in distributions of this fork.
