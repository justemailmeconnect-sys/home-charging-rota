/* Tesla Fleet API, read-only: battery levels of the household's Teslas and the Powerwall.
   Secrets (Netlify environment variables, Functions scope): TESLA_CLIENT_ID, TESLA_CLIENT_SECRET.
   Sign-in tokens are kept in Firestore under tesla/{accountId}, which the app's rules never let anyone read.

   COST GUARD. Tesla bills every Fleet API request and gives a monthly allowance (about £8 in the UK).
   Every request this code makes goes through teslaFetch(), which counts it in teslaUsage/{YYYY-MM}
   (a transaction, so two runs cannot both slip past the limit) and refuses once the month's budget is used.
   The budget sits well under the allowance, and the reader slows down as it fills:
     under 60%  normal: Powerwall hourly; cars hourly 07:00-23:00 plus 21:45 and 06:00
     60-85%     saving: Powerwall every 2 hours; cars only at 21:45 and 06:00
     85%+       stopped until the 1st of next month
   Cars that are asleep are never woken and never asked for data. */
import admin from "firebase-admin"
import { db, london, PEOPLE } from "./rota.mts"

export const FLEET = "https://fleet-api.prd.eu.vn.cloud.tesla.com"   // UK accounts are served from the EU region
export const AUTH = "https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token"
export const AUTHORIZE = "https://auth.tesla.com/oauth2/v3/authorize"
export const REDIRECT = "https://home-charging-rota.netlify.app/api/tesla/callback"
export const DOMAIN = "home-charging-rota.netlify.app"
export const SCOPES = "openid offline_access vehicle_device_data energy_device_data"
/* Requests a month. Stops at 85% (1,020). At Tesla's older published rate ($1 per 500) that is about £1.60, five times
   under the ~£8 monthly allowance, so even if the real price per request were several times higher it would still be
   covered. Raise it once Tesla's developer dashboard shows what a month actually costs. */
export const MONTHLY_BUDGET = 1200
export const SAVING_AT = 0.6, STOP_AT = 0.85

export const clientId = () => Netlify.env.get("TESLA_CLIENT_ID") || ""
export const clientSecret = () => Netlify.env.get("TESLA_CLIENT_SECRET") || ""
export const configured = () => !!(clientId() && clientSecret())

const monthKey = (t = Date.now()) => { const l = london(t); return l.y + "-" + String(l.m).padStart(2, "0") }
export async function usage() {
  const d = (await db().doc("teslaUsage/" + monthKey()).get()).data() || {}
  const count = d.count || 0, share = count / MONTHLY_BUDGET
  return { month: monthKey(), count, limit: MONTHLY_BUDGET, mode: share >= STOP_AT ? "stopped" : share >= SAVING_AT ? "saving" : "normal" }
}
/* Reserve one request in this month's count; false when the budget is used up. */
async function reserve() {
  const ref = db().doc("teslaUsage/" + monthKey())
  return db().runTransaction(async tx => {
    const n = ((await tx.get(ref)).data() || {}).count || 0
    if (n + 1 > MONTHLY_BUDGET * STOP_AT) return false
    tx.set(ref, { count: n + 1, updatedAt: new Date().toISOString() }, { merge: true })
    return true
  })
}
export class OverBudget extends Error {}
/* The only way this code talks to the billed Fleet API. */
export async function teslaFetch(path: string, token: string, init: RequestInit = {}) {
  if (!(await reserve())) throw new OverBudget("Monthly Tesla request limit reached")
  const res = await fetch(FLEET + path, { ...init, headers: { ...(init.headers || {}), authorization: "Bearer " + token, "content-type": "application/json" } })
  return res
}

/* ---------- sign-in tokens ---------- */
export async function partnerToken() {
  const r = await fetch(AUTH, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId(), client_secret: clientSecret(), scope: "openid vehicle_device_data energy_device_data", audience: FLEET }) })
  const j: any = await r.json(); if (!j.access_token) throw new Error("Tesla partner sign-in failed: " + (j.error_description || j.error || r.status))
  return j.access_token as string
}
/* Tesla needs the app registered for its region once, using the public key on the website. Not billed per vehicle. */
export async function ensureRegistered() {
  const state = db().doc("tesla-meta/registration"), s = (await state.get()).data()
  if (s && s.ok && s.domain === DOMAIN) return
  const tok = await partnerToken()
  const r = await teslaFetch("/api/1/partner_accounts", tok, { method: "POST", body: JSON.stringify({ domain: DOMAIN }) })
  if (!r.ok && r.status !== 409) throw new Error("Tesla registration failed: " + r.status + " " + (await r.text()).slice(0, 200))
  await state.set({ ok: true, domain: DOMAIN, at: new Date().toISOString() })
}
export async function exchangeCode(code: string) {
  const r = await fetch(AUTH, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId(), client_secret: clientSecret(), code, audience: FLEET, redirect_uri: REDIRECT }) })
  const j: any = await r.json(); if (!j.refresh_token) throw new Error("Tesla sign-in failed: " + (j.error_description || j.error || r.status))
  return j
}
/* A fresh access token for one connected Tesla account; Tesla rotates the refresh token, so keep the new one. */
export async function accessToken(accId: string) {
  const ref = db().doc("tesla/" + accId), a = (await ref.get()).data()
  if (!a) throw new Error("No such Tesla account")
  if (a.accessToken && a.expiresAt > Date.now() + 5 * 60e3) return a.accessToken as string
  const r = await fetch(AUTH, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: clientId(), refresh_token: a.refreshToken }) })
  const j: any = await r.json()
  if (!j.access_token) { await ref.set({ broken: (j.error_description || j.error || "refresh failed"), brokenAt: new Date().toISOString() }, { merge: true }); throw new Error("Tesla token refresh failed") }
  await ref.set({ accessToken: j.access_token, refreshToken: j.refresh_token || a.refreshToken, expiresAt: Date.now() + (j.expires_in || 28800) * 1000, broken: admin.firestore.FieldValue.delete() }, { merge: true })
  return j.access_token as string
}

/* ---------- the household's Tesla devices, shown to the owner for matching cars to people ---------- */
/* house/tesla: {accounts: {accId: {by, at}}, devices: {key: {kind, name, tail, account, id}}, map: {key: personId | 'powerwall'},
                 usage: {...}, lastSync, lastError}. Readable by the household; tokens are never in it. */
export async function refreshDevices(accId: string) {
  const tok = await accessToken(accId)
  const r = await teslaFetch("/api/1/products", tok)
  if (!r.ok) throw new Error("Tesla products failed: " + r.status)
  const list: any[] = ((await r.json()) as any).response || []
  const devices: Record<string, any> = {}
  for (const p of list) {
    if (p.vin) devices["v-" + p.vin] = { kind: "vehicle", name: p.display_name || "Tesla", tail: String(p.vin).slice(-4), account: accId, id: p.vin, state: p.state || "" }
    else if (p.energy_site_id) devices["e-" + p.energy_site_id] = { kind: "energy", name: p.site_name || "Powerwall", account: accId, id: String(p.energy_site_id),
      soc: typeof p.percentage_charged === "number" ? p.percentage_charged : null }
  }
  return devices
}

/* ---------- one reading round ---------- */
function due(kind: "energy" | "vehicle", mode: string, t = Date.now()) {
  const { hh, mm } = london(t), slot = (h: number, m: number) => hh === h && mm >= m && mm < m + 15   // the reader runs every 15 min
  if (mode === "stopped") return false
  if (kind === "energy") return mode === "normal" ? mm < 15 : hh % 2 === 0 && mm < 15
  const keyTimes = slot(21, 45) || slot(6, 0)
  if (mode === "saving") return keyTimes
  return keyTimes || (hh >= 7 && hh <= 23 && mm < 15)
}
export async function readAll(opts: { force?: boolean } = {}) {
  const houseRef = db().doc("house/tesla"), house = (await houseRef.get()).data() || {}
  const map: Record<string, string> = house.map || {}, accounts = Object.keys(house.accounts || {})
  let u = await usage(); const out = { read: [] as string[], skipped: [] as string[], mode: u.mode }
  if (!configured() || !accounts.length || u.mode === "stopped") return out
  const wantEnergy = opts.force || due("energy", u.mode), wantCars = opts.force || due("vehicle", u.mode)
  if (!wantEnergy && !wantCars) return out
  const now = new Date().toISOString(), devices: Record<string, any> = { ...(house.devices || {}) }
  try {
    for (const acc of accounts) {
      const tok = await accessToken(acc)
      /* One request per account lists every car (with whether it is asleep) and every Powerwall (with its level). */
      const fresh = await refreshDevices(acc); Object.assign(devices, fresh)
      for (const key of Object.keys(fresh)) {
        const d = fresh[key], who = map[key]
        if (!who) continue
        if (d.kind === "energy" && wantEnergy) {
          let soc = d.soc
          if (typeof soc !== "number") {
            const r = await teslaFetch("/api/1/energy_sites/" + d.id + "/live_status", tok)
            if (r.ok) soc = ((await r.json()) as any).response?.percentage_charged
          }
          if (typeof soc === "number") { await db().doc("house/powerwall").set({ soc: Math.round(soc), updatedAt: now, by: "tesla", source: "tesla" }); out.read.push("powerwall") }
        }
        if (d.kind === "vehicle" && wantCars && PEOPLE[who]) {
          if (d.state !== "online") { out.skipped.push(who + " (asleep)"); continue }   // never wake a car
          const r = await teslaFetch("/api/1/vehicles/" + d.id + "/vehicle_data?endpoints=charge_state", tok)
          if (r.status === 408) { out.skipped.push(who + " (asleep)"); continue }
          if (!r.ok) { out.skipped.push(who + " (" + r.status + ")"); continue }
          const cs = ((await r.json()) as any).response?.charge_state || {}
          if (typeof cs.battery_level === "number") {
            const prev = (await db().doc("cars/" + who).get()).data()
            await db().doc("cars/" + who).set({ soc: Math.round(cs.battery_level), updatedAt: now, by: "tesla", source: "tesla",
              charging: cs.charging_state === "Charging", prev: prev && typeof prev.soc === "number" ? Math.round(prev.soc) : null })
            out.read.push(who)
          }
        }
      }
    }
    u = await usage()
    await houseRef.set({ devices, lastSync: now, lastError: "", usage: u }, { merge: true })
  } catch (e: any) {
    u = await usage()
    await houseRef.set({ devices, lastError: e instanceof OverBudget ? "Paused: this month's Tesla limit is reached" : String(e && e.message || e).slice(0, 200), usage: u, lastSync: house.lastSync || "" }, { merge: true })
  }
  out.mode = u.mode
  return out
}
