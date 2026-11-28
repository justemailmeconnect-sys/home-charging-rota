/* Škoda MyŠkoda Public API, read-only battery level for the Enyaq. Free, for personal household use.
   The owner creates an API key in the MyŠkoda app (Manage API keys, choose the car) and pastes it, with the VIN,
   into the rota's Owner section. It is kept in Firestore skoda/key, which no app user can read.
   Škoda allows 20 requests an hour; this reads every 30 minutes, so 2 an hour. Keys expire: the expiry date
   from each reply is shown to the owner, with a warning when it is close. */
import { db, PEOPLE } from "./rota.mts"

export const SKODA = "https://public.api.connect.skoda-auto.cz"
export const SKODA_PERSON = "abdul-haleem"   // whose battery tile the Enyaq fills in

/* Škoda's documentation does not name the battery field, so look for it: known names first, then any
   state-of-charge-looking number from 0 to 100 inside the charging part of the reply. */
const NAMES = ["stateOfChargeInPercent", "batteryStateOfChargeInPercent", "stateOfCharge", "batteryLevel", "soc", "chargeLevelInPercent", "batteryPercent"]
export function findSoc(obj: any): { soc: number; field: string } | null {
  const hits: { soc: number; field: string; rank: number }[] = []
  const walk = (o: any, path: string) => {
    if (!o || typeof o !== "object") return
    for (const k of Object.keys(o)) {
      const v = o[k], p = path ? path + "." + k : k
      if (typeof v === "number" && v >= 0 && v <= 100) {
        const i = NAMES.findIndex(n => n.toLowerCase() === k.toLowerCase())
        if (i >= 0) hits.push({ soc: v, field: p, rank: i })
        else if (/state.?of.?charge|soc|batterylevel|chargelevel/i.test(k) && !/target|limit|max|min/i.test(k)) hits.push({ soc: v, field: p, rank: 50 })
      } else if (v && typeof v === "object") walk(v, p)
    }
  }
  walk(obj, "")
  hits.sort((a, b) => a.rank - b.rank)
  return hits[0] || null
}
export function isCharging(v: any) {
  const c = v && v.charging || {}
  return [c.state, c.chargingState, c.status && c.status.state].some((s: any) => typeof s === "string" && /^CHARGING$/i.test(s))
}
export async function readSkoda(opts: { apiKey?: string; vin?: string } = {}) {
  const keyRef = db().doc("skoda/key"), saved = (await keyRef.get()).data() || {}
  const apiKey = opts.apiKey || saved.apiKey, vin = opts.vin || saved.vin, person = saved.person || SKODA_PERSON
  const statusRef = db().doc("house/skoda"), now = new Date().toISOString()
  if (!apiKey || !vin) return { ok: false, error: "No Škoda key yet" }
  const r = await fetch(SKODA + "/api/v1/vehicles/" + encodeURIComponent(vin), { headers: { "X-API-Key": apiKey, accept: "application/json" } })
  const expiresAt = r.headers.get("X-API-Key-Expires-At") || saved.expiresAt || ""
  const problem = r.status === 401 ? "The Škoda key has expired. Create a new one in the MyŠkoda app and paste it in the Owner section."
    : r.status === 403 ? "The Škoda key does not cover this car (check the VIN, or create the key with the Enyaq selected)."
    : r.status === 429 ? "Škoda's hourly limit was reached; it will try again later."
    : !r.ok ? "Škoda replied " + r.status + "." : ""
  if (problem) { await statusRef.set({ lastError: problem, expiresAt, connected: !!saved.apiKey }, { merge: true }); return { ok: false, error: problem } }
  const body: any = await r.json(), v = body.vehicle || body
  const found = findSoc(v.charging || v) || findSoc(v)
  const chargingKeys = Object.keys(v.charging || {}).join(", ")
  if (!found) {
    await statusRef.set({ connected: true, lastError: "Connected, but the battery level was not in Škoda's reply. Fields seen under charging: " + (chargingKeys || "none"), expiresAt, lastSync: now }, { merge: true })
    return { ok: false, error: "No battery level in the reply", chargingKeys }
  }
  if (PEOPLE[person]) {
    const prev = (await db().doc("cars/" + person).get()).data()
    await db().doc("cars/" + person).set({ soc: Math.round(found.soc), updatedAt: now, by: "skoda", source: "skoda", charging: isCharging(v),
      prev: prev && typeof prev.soc === "number" ? Math.round(prev.soc) : null })
  }
  await statusRef.set({ connected: true, lastSync: now, lastError: "", expiresAt, field: found.field, name: v.name || "Enyaq", vinTail: String(vin).slice(-4) }, { merge: true })
  return { ok: true, soc: Math.round(found.soc), field: found.field }
}
