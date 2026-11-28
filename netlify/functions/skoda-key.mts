/* POST /api/skoda/key {apiKey, vin} — the owner pastes the MyŠkoda API key and the car's VIN.
   It is checked against Škoda straight away and kept only if it works. */
import type { Config } from "@netlify/functions"
import { app, db, ownerUids } from "../lib/rota.mts"
import { readSkoda, SKODA_PERSON } from "../lib/skoda.mts"
export default async (req: Request) => {
  let uid: string
  try { uid = (await app().auth().verifyIdToken((req.headers.get("authorization") || "").replace(/^Bearer /, ""))).uid }
  catch { return new Response("Not signed in", { status: 401 }) }
  if (!(await ownerUids()).includes(uid)) return new Response("Owner only", { status: 403 })
  let b: any = {}; try { b = await req.json() } catch {}
  const apiKey = String(b.apiKey || "").trim(), vin = String(b.vin || "").trim().toUpperCase()
  if (!apiKey || !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return Response.json({ error: "Paste the API key and the 17-character VIN." }, { status: 400 })
  const res = await readSkoda({ apiKey, vin })
  if (!res.ok && !("chargingKeys" in res)) return Response.json({ error: res.error }, { status: 400 })
  await db().doc("skoda/key").set({ apiKey, vin, person: SKODA_PERSON, by: uid, at: new Date().toISOString() })
  return Response.json(res)
}
export const config: Config = { path: "/api/skoda/key", method: "POST" }
