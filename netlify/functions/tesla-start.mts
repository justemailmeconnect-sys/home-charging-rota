/* POST /api/tesla/start — the owner taps Connect Tesla; this returns Tesla's own sign-in page address.
   The rota never sees the Tesla password. */
import type { Config } from "@netlify/functions"
import { app, db, ownerUids } from "../lib/rota.mts"
import { configured, ensureRegistered, clientId, AUTHORIZE, REDIRECT, SCOPES } from "../lib/tesla.mts"

export default async (req: Request) => {
  let uid: string
  try { uid = (await app().auth().verifyIdToken((req.headers.get("authorization") || "").replace(/^Bearer /, ""))).uid }
  catch { return new Response("Not signed in", { status: 401 }) }
  if (!(await ownerUids()).includes(uid)) return new Response("Owner only", { status: 403 })
  if (!configured()) return Response.json({ error: "Tesla is not set up yet: add TESLA_CLIENT_ID and TESLA_CLIENT_SECRET in Netlify." }, { status: 400 })
  try { await ensureRegistered() } catch (e: any) { return Response.json({ error: String(e.message || e) }, { status: 502 }) }
  const state = crypto.randomUUID()
  await db().doc("tesla-meta/state-" + state).set({ uid, at: Date.now() })
  const url = AUTHORIZE + "?" + new URLSearchParams({ response_type: "code", client_id: clientId(), redirect_uri: REDIRECT, scope: SCOPES, state, locale: "en-GB", prompt: "login" })
  return Response.json({ url })
}
export const config: Config = { path: "/api/tesla/start", method: "POST" }
