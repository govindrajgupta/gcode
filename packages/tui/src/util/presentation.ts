import { brand } from "../brand"

const reset = "\x1b[0m"
const bold = "\x1b[1m"
const dim = "\x1b[90m"
const cyan = "\x1b[38;2;77;225;214m"
const violet = "\x1b[38;2;174;126;255m"
const magenta = "\x1b[38;2;255;111;202m"

function wordmark(pad = "") {
  return brand.logo.g.map((line, index) =>
    `${pad}${cyan}${line}${reset} ${index % 2 === 0 ? violet : magenta}${brand.logo.code[index]}${reset}`,
  )
}

export type SessionEpilogue = { readonly title: string; readonly sessionID?: string }

// Printed after the TUI closes.
export function epilogue(input: { readonly session?: SessionEpilogue; readonly updatedVersion?: string }) {
  if (!input.session && !input.updatedVersion) return
  const row = (label: string, value: string) => `  ${dim}${label.padEnd(10, " ")}${reset}${bold}${value}${reset}`
  return [
    ...wordmark("  "),
    "",
    ...(input.updatedVersion
      ? [`  ${dim}Run ${reset}${bold}gcode${reset}${dim} to use ${reset}${bold}${input.updatedVersion}${reset}`, ""]
      : []),
    ...(input.session
      ? [row("Session", input.session.title), ...(input.session.sessionID ? [row("Resume", `gcode -s ${input.session.sessionID}`)] : []), ""]
      : []),
  ].join("\n")
}
