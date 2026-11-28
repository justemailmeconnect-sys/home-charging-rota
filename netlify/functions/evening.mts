/* 10pm London, every night: tell anyone low (under 30%) with nothing booked that a charger is still free,
   and send the owner a one-line summary of tonight. Netlify schedules run in UTC, so this runs at 21:00
   and 22:00 UTC and only acts when it is 10pm in London (21:00 UTC in summer, 22:00 UTC in winter). */
import type { Config } from "@netlify/functions"
import { db, london, currentNight, allBookings, push, tokensForPerson, tokensForUids, ownerUids, PEOPLE, CHARGERS, LOW, CHEAP, names } from "../lib/rota.mts"

export default async () => {
  if (london(Date.now()).hh !== 22) return
  const night = currentNight(), bookings = (await allBookings()).filter(b => b.date === night)
  const taken = new Set(bookings.map(b => b.charger)), free = Object.keys(CHARGERS).filter(c => !taken.has(c))
  const cars: Record<string, any> = {}
  ;(await db().collection("cars").get()).docs.forEach(d => { cars[d.id] = d.data() })
  const low = Object.keys(PEOPLE).filter(p => typeof cars[p]?.soc === "number" && cars[p].soc < LOW && !bookings.some(b => b.who === p))
  if (free.length) {
    for (const p of low) {
      await push(await tokensForPerson(p), "Charge tonight?",
        "You are on " + Math.round(cars[p].soc) + "% and " + free.map(c => CHARGERS[c]).join(" and ") + (free.length > 1 ? " are" : " is") + " free " + CHEAP[0] + " to " + CHEAP[1] + ". Open the rota to book.", "evening-low")
    }
  }
  const who = bookings.map(b => CHARGERS[b.charger] + ": " + PEOPLE[b.who]).join(", ")
  const summary = (who || "Nobody booked tonight") + "." + (low.length ? " Low with no booking: " + names(low) + "." : "")
  await push(await tokensForUids(await ownerUids()), "Tonight's charging", summary, "evening-owner")
}

export const config: Config = { schedule: "0 21,22 * * *" }   // 10pm London: 21:00 UTC in BST, 22:00 UTC in GMT
