/* POST /api/tesla/now — the owner taps "Read now" (for example after matching cars to people).
   Still counted against the monthly limit, and refused once it is reached. Limited to once every 10 minutes. */
import type { Config } from "@netlify/functions"
import { app, db, ownerUids } from "../lib/rota.mts"
import { readAll } from "../lib/tesla.mts"
export default async (req: Request) => {
  let uid: string
  try { uid = (await app().auth().verifyIdToken((req.headers.get("authorization") || "").replace(/^Bearer /, ""))).uid }
  catch { return new Response("Not signed in", { status: 401 }) }
  if (!(await ownerUids()).includes(uid)) return new Response("Owner only", { status: 403 })
  const ref = db().doc("tesla-meta/manual"), last = ((await ref.get()).data() || {}).at || 0
  if (Date.now() - last < 10 * 60e3) return Response.json({ error: "Read again in a few minutes." }, { status: 429 })
  await ref.set({ at: Date.now() })
  return Response.json(await readAll({ force: true }))
}
export const config: Config = { path: "/api/tesla/now", method: "POST" }
