/** "12 sleeps to go" until Christmas Day, by the phone's own date. Nothing once Christmas has passed. */
export function sleepsToGo(now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const xmas = new Date(now.getFullYear(), 11, 25)
  const days = Math.round((xmas.getTime() - today.getTime()) / 864e5)
  if (days > 1) return `${days} sleeps to go`
  if (days === 1) return 'One sleep to go'
  if (days === 0) return 'It’s today'
  return ''
}
