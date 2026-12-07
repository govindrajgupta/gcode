import { lookup } from "node:dns/promises"
import ipaddr from "ipaddr.js"

const smtpPorts = new Set([465, 587, 2525])
const blockedSuffixes = [".local", ".localhost", ".internal", ".lan", ".home", ".test", ".invalid", ".example", ".onion", ".arpa"]

export async function validateSmtpTarget(rawHost: string, port: number, secure: boolean) {
  const host = rawHost.trim().toLowerCase()
  if (host.length > 253 || host.length < 4 || host.endsWith(".") || ipaddr.isValid(host)) {
    throw new Error("Use a public SMTP hostname")
  }
  const labels = host.split(".")
  if (labels.length < 2 || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error("Use a valid SMTP hostname")
  }
  if (blockedSuffixes.some((suffix) => host.endsWith(suffix))) throw new Error("Use a public SMTP hostname")
  if (!smtpPorts.has(port) || (port === 465) !== secure) {
    throw new Error("Use TLS port 465 or STARTTLS port 587/2525")
  }
  const addresses = await lookup(host, { all: true }).catch(() => [])
  if (!addresses.length) throw new Error("SMTP hostname could not be resolved")
  if (addresses.some(({ address }) => ipaddr.process(address).range() !== "unicast")) {
    throw new Error("SMTP hostname resolves to a non-public address")
  }
  return host
}
