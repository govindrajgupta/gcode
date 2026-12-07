const privateKeys = new Set(["GCODE_API_TOKEN", "GCODE_USER_ID"])

export function stripPrivateEnv<T>(input: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(input).filter(([key]) => !privateKeys.has(key.toUpperCase()))) as Record<
    string,
    T
  >
}

/** Keep Gcode's login credentials out of commands and interactive terminals. */
export function childProcessEnv(input: Readonly<Record<string, string | undefined>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(stripPrivateEnv(input)).filter((entry): entry is [string, string] => entry[1] !== undefined),
  )
}
