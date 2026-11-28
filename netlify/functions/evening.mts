/* 10pm London, every night:
   - if a charger is still free tonight, tell the people who need it most (the same ranking the app shows under
     Charging tonight: battery level, an early start tomorrow, nights already charged this week), one per free charger;
   - if frost is forecast, tell anyone whose car is parked to leave before 10am to set it to warm up first;
   - send the owner a one-line summary of tonight.
   Netlify schedules run in UTC, so this runs at 21:00 and 22:00 UTC and only acts when it is 10pm in London
   (21:00 UTC in summer, 22:00 UTC in winter). */
import type { Config } from "@netlify/functions"
import { db, london, londonToUtc, currentNight, allBookings, push, tokensForPerson, tokensForUids, ownerUids, activeParking, leaveTs,
  PEOPLE, CHARGERS, CHEAP, names } from "../lib/rota.mts"
import { rankNeed, weekOf, nextDay, FROST_AT } from "../lib/need.mts"

const temp = (v: number) => (Math.round(v) < 0 ? "−" + Math.abs(Math.round(v)) : String(Math.round(v))) + "°C"

export default async () => {
  const now = Date.now()
  if (london(now).hh !== 22) return
  const night = currentNight(now), all = await allBookings(), bookings = all.filter(b => b.date === night)
  const taken = new Set(bookings.map(b => b.charger)), free = Object.keys(CHARGERS).filter(c => !taken.has(c))
  const cars: Record<string, any> = {}
  ;(await db().collection("cars").get()).docs.forEach(d => { cars[d.id] = d.data() })
  const parking = await activeParking()
  const [ty, tm, td] = nextDay(night).split("-").map(Number)
  const early = londonToUtc(ty, tm, td, 9, 0), morning = londonToUtc(ty, tm, td, 10, 0), wk = weekOf(night)

  /* who needs a charger most */
  const ranked = rankNeed(Object.keys(PEOPLE).filter(p => typeof cars[p]?.soc === "number" && !bookings.some(b => b.who === p)).map(p => {
    const r = parking[p], lt = leaveTs(r)
    return { id: p, soc: Math.round(cars[p].soc), early: lt != null && lt > now && lt <= early, notLeaving: !!r && r.leave === "none",
      weekN: all.filter(b => b.who === p && b.date !== night && weekOf(b.date) === wk).length }
  }))
  const suggested = ranked.slice(0, free.length)
  for (const x of suggested) {
    await push(await tokensForPerson(x.id), "You're first in line tonight",
      "You are on " + x.soc + "% and " + free.map(c => CHARGERS[c]).join(" and ") + (free.length > 1 ? " are" : " is") + " free " +
      CHEAP[0] + " to " + CHEAP[1] + ". Open the rota to book.", "evening-suggest")
  }

  /* frost */
  const w = (await db().doc("house/weather").get()).data()
  const frost = w && w.night === night && typeof w.low === "number" && w.low <= FROST_AT && now - Date.parse(w.at) < 3 * 3600e3 ? w : null
  if (frost) {
    for (const p of Object.keys(parking)) {
      const lt = leaveTs(parking[p])
      if (lt == null || lt <= now || lt > morning) continue
      await push(await tokensForPerson(p), "Frost tonight",
        "Down to " + temp(frost.low) + (frost.lowAt ? " around " + frost.lowAt : "") + ". Set your car to warm up before you leave at " +
        parking[p].leave + ", so the windows are clear and the battery is warm.", "frost")
    }
  }

  const who = bookings.map(b => CHARGERS[b.charger] + ": " + PEOPLE[b.who]).join(", ")
  const summary = (who || "Nobody booked tonight") + "." + (suggested.length ? " Suggested for the free charger" + (suggested.length > 1 ? "s" : "") + ": " + names(suggested.map(x => x.id)) + "." : "") +
    (frost ? " Frost: down to " + temp(frost.low) + "." : "")
  await push(await tokensForUids(await ownerUids()), "Tonight's charging", summary, "evening-owner")
}

export const config: Config = { schedule: "0 21,22 * * *" }   // 10pm London: 21:00 UTC in BST, 22:00 UTC in GMT
