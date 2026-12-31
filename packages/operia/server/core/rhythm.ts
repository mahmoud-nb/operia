// Rythme des routines : calcul de dates seul, sans base ni réseau.

export const LAST_DAY = 31

/** Jour d'un mois donné : 31 désigne le dernier jour. */
const monthDay = (year: number, month: number, day: number, hour: number) => {
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, day >= LAST_DAY ? last : Math.min(day, last), hour)
}

/** Occurrences qui encadrent un instant : la dernière passée et la prochaine (heure de la machine). */
export function occurrences(routine: { every: string, day: number, hour: number }, now = new Date()): { last: Date, next: Date } | null {
  const { every, day, hour } = routine
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  if (every === 'day') {
    const today = new Date(y, m, d, hour)
    return today <= now ? { last: today, next: new Date(y, m, d + 1, hour) } : { last: new Date(y, m, d - 1, hour), next: today }
  }
  if (every === 'week') {
    const shift = day - (now.getDay() || 7)
    const here = new Date(y, m, d + shift, hour)
    return here <= now ? { last: here, next: new Date(y, m, d + shift + 7, hour) } : { last: new Date(y, m, d + shift - 7, hour), next: here }
  }
  if (every === 'month') {
    const here = monthDay(y, m, day, hour)
    return here <= now ? { last: here, next: monthDay(y, m + 1, day, hour) } : { last: monthDay(y, m - 1, day, hour), next: here }
  }
  return null
}
