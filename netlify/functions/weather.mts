/* Every 30 minutes: the current Blackburn weather and tonight's lowest temperature from Open-Meteo (free, no key),
   saved to house/weather. Every phone reads this one shared reading instead of asking Open-Meteo itself, so the
   household never runs into Open-Meteo's limits. A phone only asks Open-Meteo directly if this reading is over
   90 minutes old. */
import type { Config } from "@netlify/functions"
import { db, currentNight } from "../lib/rota.mts"
import { overnightLow } from "../lib/need.mts"

const URL = "https://api.open-meteo.com/v1/forecast?latitude=53.748&longitude=-2.482" +
  "&current=weather_code,temperature_2m,wind_speed_10m,wind_direction_10m&hourly=temperature_2m" +
  "&past_days=1&forecast_days=2&timezone=Europe%2FLondon"
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)

export default async () => {
  const r = await fetch(URL)
  if (!r.ok) { console.log("Open-Meteo answered " + r.status); return }
  const j: any = await r.json(), c = j.current || {}
  if (num(c.weather_code) === null) { console.log("Open-Meteo sent no weather code"); return }
  const night = currentNight(), low = overnightLow(j.hourly?.time || [], j.hourly?.temperature_2m || [], night)
  await db().doc("house/weather").set({
    code: c.weather_code, temp: num(c.temperature_2m), windSpeed: num(c.wind_speed_10m), windFrom: num(c.wind_direction_10m),
    night, low: low ? low.min : null, lowAt: low ? low.at : null, at: new Date().toISOString(), source: "open-meteo",
  })
}

export const config: Config = { schedule: "*/30 * * * *" }
