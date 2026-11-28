/* POST /api/notify — the app calls this right after a change that someone else should hear about.
   The caller proves who they are with their Firebase sign-in token, and every message is checked against
   the database before it is sent, so the app cannot be used to send made-up alerts. */
import type { Config } from "@netlify/functions"
import { app, db, personOfUid, tokensForPerson, tokensForUids, tokensExceptUid, push, PEOPLE, activeParking, blockedMap, names } from "../lib/rota.mts"

const recent = (iso: unknown, ms = 3 * 60e3) => typeof iso === "string" && Date.now() - Date.parse(iso) < ms

export default async (req: Request) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 })
  let uid: string
  try {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer /, "")
    uid = (await app().auth().verifyIdToken(tok)).uid
  } catch { return new Response("Not signed in", { status: 401 }) }
  const me = await personOfUid(uid)
  if (!me) return new Response("Not a member", { status: 403 })
  let body: any = {}
  try { body = await req.json() } catch {}
  const type = String(body.type || ""), to = String(body.to || "")
  let sent = 0

  if (type === "moved" && PEOPLE[to] && to !== me) {
    /* Anyone in the household can move or remove someone else's car; the record must say it was them, just now. */
    const p = (await db().doc("parking/" + to).get()).data()
    if (p && p.movedBy === me && recent(p.movedAt) && !p.reviewed) {
      const where = p.removed ? "off the driveway" : "to a new space"
      sent = await push(await tokensForPerson(to), PEOPLE[me] + " moved your car", "Your car was moved " + where + ". Open the rota to check it and your leaving time.", "moved")
    }
  } else if (type === "battery" && PEOPLE[to] && to !== me) {
    const c = (await db().doc("cars/" + to).get()).data()
    if (c && c.by === me && recent(c.updatedAt)) {
      sent = await push(await tokensForPerson(to), PEOPLE[me] + " changed your battery",
        "Set to " + Math.round(c.soc) + "%" + (typeof c.prev === "number" ? " (was " + c.prev + "%)" : "") + ". Open the rota if that is wrong.", "battery")
    }
  } else if (type === "note") {
    const n = (await db().doc("notes/" + uid).get()).data()
    const item = n && n.items && n.items[String(body.noteId || "")]
    if (item && recent(item.at) && item.person === me) {
      const text = String(item.text || "").slice(0, 140)
      sent = await push(await tokensExceptUid(uid), "Note from " + PEOPLE[me], text, "note")
    }
  } else if (type === "parked") {
    /* Someone parked: tell anyone newly blocked in, once per situation. */
    const blocked = blockedMap(await activeParking())
    for (const pid of Object.keys(blocked)) {
      const b = blocked[pid], key = b.drive + "|" + b.leave + "|" + b.by.sort().join(",")
      const stateRef = db().doc("notifyState/" + pid), state = (await stateRef.get()).data() || {}
      if (state.blockedKey === key) continue
      await stateRef.set({ blockedKey: key, at: new Date().toISOString() }, { merge: true })
      sent += await push(await tokensForPerson(pid), "You are blocked in",
        names(b.by) + (b.by.length > 1 ? " are" : " is") + " between you and the road. You leave at " + b.leave + ". Sort out a swap.", "blocked")
    }
  } else if (type === "test") {
    /* Anyone can send a test alert to their own phone. */
    sent = await push(await tokensForUids([uid]), "Test alert", "Alerts are working on this phone, " + PEOPLE[me] + ".", "test")
  } else {
    return new Response("Unknown or invalid notification", { status: 400 })
  }
  return Response.json({ sent })
}

export const config: Config = { path: "/api/notify", method: "POST" }
