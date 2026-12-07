import { CronExpressionParser } from "cron-parser"

export function nextDailyRun(rawCron: string, rawTimezone: string) {
  const cron = rawCron.trim().replaceAll(/\s+/g, " ")
  const timezone = rawTimezone.trim()
  const fields = cron.split(" ")
  if (fields.length !== 5 || !/^\d{1,2}$/.test(fields[0]) || !/^\d{1,2}$/.test(fields[1]) || fields.slice(2).some((field) => field !== "*")) {
    throw new Error("Use a daily five-field schedule such as 0 9 * * *")
  }
  if (timezone.length > 64) throw new Error("Invalid timezone")
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone })
    const next = CronExpressionParser.parse(cron, { currentDate: new Date(), tz: timezone }).next().toDate()
    if (Number.isNaN(next.getTime())) throw new Error("Invalid schedule")
    return { cron, timezone, nextRunAt: next.toISOString() }
  } catch {
    throw new Error("Invalid daily schedule or timezone")
  }
}
