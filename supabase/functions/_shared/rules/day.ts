// Dates in CueWho are days in Lagos (UTC+1, no daylight saving).
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' })
export function lagosDay(now: Date, offsetDays = 0): string {
  return fmt.format(new Date(now.getTime() + offsetDays * 86_400_000))
}
