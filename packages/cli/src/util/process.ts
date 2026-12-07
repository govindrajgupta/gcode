import path from "node:path"

const entrypoint = process.argv[1] ? path.resolve(process.argv[1]) : undefined

export function selfCommand() {
  const runtime = path.basename(process.execPath, path.extname(process.execPath)).toLowerCase()
  if (runtime !== "bun" && runtime !== "node" && runtime !== "nodejs") return [process.execPath]
  if (!entrypoint) throw new Error("Failed to resolve CLI entrypoint")
  if (runtime === "node" || runtime === "nodejs") return [process.execPath, ...nodeFlags(), entrypoint]
  // Source installs load the terminal's TSX transform with Bun's --preload.
  // Standalone server children must inherit it, or imports of TUI modules fail.
  return [process.execPath, ...bunPreloads(), entrypoint]
}

function bunPreloads() {
  return process.execArgv.flatMap((arg, index, args) => {
    if (arg === "--preload" || arg === "-r") return args[index + 1] ? [arg, args[index + 1]] : []
    if (index > 0 && (args[index - 1] === "--preload" || args[index - 1] === "-r")) return []
    if (arg.startsWith("--preload=") || arg.startsWith("-r=")) return [arg]
    return []
  })
}

function nodeFlags() {
  return process.execArgv.flatMap((arg, index, args) => {
    if (index > 0 && args[index - 1] === "--conditions") return []
    if (arg === "--conditions") return args[index + 1] ? [arg, args[index + 1]] : []
    if (arg.startsWith("--conditions=")) return [arg]
    if (
      arg === "--experimental-ffi" ||
      arg === "--use-system-ca" ||
      arg === "--enable-source-maps" ||
      arg === "--no-addons"
    )
      return [arg]
    if (arg === "--no-warnings" || arg.startsWith("--disable-warning=")) return [arg]
    return []
  })
}
