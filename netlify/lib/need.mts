/* Pure rules shared with index.html: who needs a charger most tonight, and tonight's lowest temperature.
   index.html has the same functions with the same names (needScore, rankNeed, weekOf, overnightLow,
   FULL_ENOUGH, FROST_AT). Keep the two in step: tests/pure.test.mjs runs the same cases through both. */

export const FULL_ENOUGH = 80   // a car at or above this level is never suggested
export const FROST_AT = 2       // °C: at or below this overnight, warn about frost

export type Need = { id: string; soc: number; early: boolean; notLeaving: boolean; weekN: number }

/* Higher means more need: an emptier battery, an early start tomorrow, and fewer nights charged this week.
   100 - battery, +15 for leaving before 09:00 tomorrow, -10 for not leaving, -8 per night already charged this week. */
export const needScore = (x: Need) => (100 - x.soc) + (x.early ? 15 : 0) - (x.notLeaving ? 10 : 0) - 8 * x.weekN

/* Most need first; a lower battery breaks a tie. Cars at FULL_ENOUGH or above are left out. */
export function rankNeed<T extends Need>(list: T[]): T[] {
  return list.filter(x => x.soc < FULL_ENOUGH).sort((a, b) => needScore(b) - needScore(a) || a.soc - b.soc)
}

/* The Monday (YYYY-MM-DD) of the Monday-to-Sunday week a night's date falls in. */
export function weekOf(date: string) {
  const [y, m, d] = date.split("-").map(Number), t = Date.UTC(y, m - 1, d), back = (new Date(t).getUTCDay() + 6) % 7
  return new Date(t - back * 86400000).toISOString().slice(0, 10)
}
export function nextDay(date: string) {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

/* The lowest hourly temperature from 18:00 on the night's date to 09:00 the next morning, from Open-Meteo's
   hourly forecast (times are London wall clock, "YYYY-MM-DDTHH:MM"). null when no hour in that window is known. */
export function overnightLow(times: string[], temps: number[], night: string) {
  const from = night + "T18:00", to = nextDay(night) + "T09:00"
  let min: number | null = null, at: string | null = null
  times.forEach((t, i) => {
    const v = temps[i]
    if (typeof t === "string" && t >= from && t < to && Number.isFinite(v) && (min === null || v < min)) { min = v; at = t.slice(11, 16) }
  })
  return min === null ? null : { min: min as number, at: at as string }
}
