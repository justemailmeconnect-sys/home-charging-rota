/* Shared server code for the Home Charging Rota push notifications.
   Firebase Admin reads the household data and sends pushes through Firebase Cloud Messaging.
   The service account comes from two environment variables (Functions scope), set in the Netlify UI:
   FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY. The whole key file is too big for Netlify's 4 KB limit. */
import admin from "firebase-admin"

export const PROJECT_ID = "home-charging-rota"
export const APP_URL = "https://home-charging-rota.netlify.app/"

/* Keep in step with PEOPLE / CHARGERS / constants in index.html. */
export const PEOPLE: Record<string, string> = {
  asif: "Asif", zainab: "Zainab", raza: "Raza", "abdul-haleem": "Abdul Haleem", nida: "Nida", ali: "Ali", dad: "Dad",
}
export const CHARGERS: Record<string, string> = { "andersen-1": "Andersen 1", "andersen-2": "Andersen 2" }
export const LOW = 30
export const CHEAP = ["23:30", "05:30"]
export const DRIVE_RESET = "15:00"

export function app() {
  if (admin.apps.length) return admin.app()
  const clientEmail = Netlify.env.get("FIREBASE_CLIENT_EMAIL")
  const privateKey = (Netlify.env.get("FIREBASE_PRIVATE_KEY") || "").replace(/\\n/g, "\n").replace(/^"|"$/g, "")
  if (!clientEmail || !privateKey) throw new Error("FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are not set")
  return admin.initializeApp({ credential: admin.credential.cert({ projectId: PROJECT_ID, clientEmail, privateKey }), projectId: PROJECT_ID })
}
export const db = () => app().firestore()

/* ---------- London time ---------- */
const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
export function london(t: number) {
  const p: Record<string, string> = {}
  for (const x of fmt.formatToParts(new Date(t))) p[x.type] = x.value
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute }
}
function offsetMin(t: number) { const l = london(t); return (Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm) - Math.floor(t / 60000) * 60000) / 60000 }
/* A London wall-clock time as a timestamp. */
export function londonToUtc(y: number, m: number, d: number, hh: number, mm: number) {
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  return guess - offsetMin(guess) * 60000
}
const pad = (n: number) => String(n).padStart(2, "0")
const ymd = (l: { y: number; m: number; d: number }) => l.y + "-" + pad(l.m) + "-" + pad(l.d)
/* The night a moment belongs to, as YYYY-MM-DD, named by the evening it starts on (London time). It
   turns over when the cheap window ends at 05:30: from Saturday 05:30 to Sunday 05:30 it is Saturday. */
export function currentNight(t = Date.now()) {
  const l = london(t)
  return l.hh * 60 + l.mm < 5 * 60 + 30 ? ymd(london(t - 24 * 3600e3)) : ymd(l)
}
/* Next time HH:MM comes round in London after t. */
export function nextOccurrence(hhmm: string, t: number) {
  const [hh, mm] = hhmm.split(":").map(Number), l = london(t)
  let at = londonToUtc(l.y, l.m, l.d, hh, mm)
  if (at <= t) { const n = london(t + 24 * 3600e3); at = londonToUtc(n.y, n.m, n.d, hh, mm) }
  return at
}
export function lastDriveReset(t = Date.now()) {
  const [hh, mm] = DRIVE_RESET.split(":").map(Number), l = london(t)
  let at = londonToUtc(l.y, l.m, l.d, hh, mm)
  if (at > t) { const p = london(t - 24 * 3600e3); at = londonToUtc(p.y, p.m, p.d, hh, mm) }
  return at
}

/* ---------- data helpers ---------- */
export async function personOfUid(uid: string) {
  const m = await db().doc("members/" + uid).get()
  return m.exists ? (m.data()!.person as string | undefined) : undefined
}
export async function ownerUids(): Promise<string[]> {
  const o = await db().doc("config/owner").get()
  const v = o.exists ? o.data()!.uids : []
  return (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,]+/) : []).map((x: unknown) => String(x).trim()).filter(Boolean)
}
/* Push addresses: pushTokens/{uid} {token, person}. */
async function tokensWhere(filter: (d: FirebaseFirestore.DocumentData, id: string) => boolean) {
  const snap = await db().collection("pushTokens").get()
  return snap.docs.filter(d => d.data().token && filter(d.data(), d.id)).map(d => ({ uid: d.id, token: d.data().token as string }))
}
export const tokensForPerson = (person: string) => tokensWhere(d => d.person === person)
export const tokensForUids = (uids: string[]) => tokensWhere((_, id) => uids.includes(id))
export const tokensExceptUid = (uid: string) => tokensWhere((_, id) => id !== uid)

/* Send one notification to some phones; forget addresses that no longer work.
   icon: the colour app icon shown in the notification. badge: a white-on-transparent silhouette for
   the Android status bar, which draws only the shape (a full-colour icon there shows as a white square). */
export async function push(targets: { uid: string; token: string }[], title: string, body: string, tag: string) {
  if (!targets.length) return 0
  const res = await app().messaging().sendEach(targets.map(t => ({
    token: t.token,
    notification: { title, body },
    webpush: { notification: { icon: APP_URL + "icons/icon-192.png", badge: APP_URL + "icons/badge-96.png", tag }, fcmOptions: { link: APP_URL } },
  })))
  await Promise.all(res.responses.map((r, i) => {
    const code = r.error && r.error.code
    if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token")
      return db().doc("pushTokens/" + targets[i].uid).delete()
  }))
  return res.successCount
}

/* Parking that counts: entered since the latest 3pm reset, with a drive and slot. */
export async function activeParking() {
  const cut = lastDriveReset(), out: Record<string, any> = {}
  const snap = await db().collection("parking").get()
  snap.docs.forEach(d => {
    const v = d.data()
    if (PEOPLE[d.id] && typeof v.drive === "string" && Number.isInteger(v.slot) && Date.parse(v.updatedAt) >= cut) out[d.id] = v
  })
  return out
}
export function leaveTs(r: any) {
  if (!r || !/^\d{2}:\d{2}$/.test(r.leave || "")) return null
  const t = Date.parse(r.updatedAt); if (isNaN(t)) return null
  return nextOccurrence(r.leave, t)
}
/* For each person with a leaving time, who is between them and the road and not gone before them. */
export function blockedMap(parking: Record<string, any>) {
  const now = Date.now(), out: Record<string, { by: string[]; leave: string; drive: string }> = {}
  for (const pid of Object.keys(parking)) {
    const r = parking[pid], mine = leaveTs(r)
    if (mine == null || mine < now) continue
    const by = Object.keys(parking).filter(o => o !== pid && parking[o].drive === r.drive && parking[o].slot < r.slot).filter(o => {
      const t = leaveTs(parking[o]); return t == null || t < now || t > mine
    })
    if (by.length) out[pid] = { by, leave: r.leave, drive: r.drive }
  }
  return out
}
export async function allBookings() {
  const out: any[] = []
  const b = await db().collection("bookings").get()
  b.docs.forEach(d => { const items = d.data().items || {}; for (const k of Object.keys(items)) out.push({ ...items[k], id: k, uid: d.id }) })
  const s = await db().collection("sessions").get()
  s.docs.forEach(d => out.push({ ...d.data(), id: d.id }))
  return out.filter(x => PEOPLE[x.who] && CHARGERS[x.charger] && /^\d{4}-\d{2}-\d{2}$/.test(x.date || ""))
}
export const names = (ids: string[]) => { const n = ids.map(i => PEOPLE[i] || i); return n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n[n.length - 1] : n[0] || "" }
