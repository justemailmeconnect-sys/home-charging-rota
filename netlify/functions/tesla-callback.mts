/* GET /api/tesla/callback — Tesla sends the owner back here after sign-in. Swap the one-time code for
   tokens, keep them where no one can read them, list the account's cars and Powerwalls, then go back to the app. */
import type { Config } from "@netlify/functions"
import { db, APP_URL } from "../lib/rota.mts"
import { exchangeCode, refreshDevices } from "../lib/tesla.mts"

export default async (req: Request) => {
  const u = new URL(req.url), code = u.searchParams.get("code") || "", state = u.searchParams.get("state") || ""
  const back = (msg: string) => Response.redirect(APP_URL + "#tesla-" + msg, 302)
  if (!code || !/^[\w-]{10,}$/.test(state)) return back("cancelled")
  const sRef = db().doc("tesla-meta/state-" + state), s = (await sRef.get()).data()
  await sRef.delete()
  if (!s || Date.now() - s.at > 15 * 60e3) return back("expired")
  try {
    const t = await exchangeCode(code)
    const sub = (() => { try { return JSON.parse(Buffer.from(String(t.id_token || "").split(".")[1] || "", "base64").toString()).sub } catch { return "" } })()
    const accId = sub || crypto.randomUUID()
    await db().doc("tesla/" + accId).set({ refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + (t.expires_in || 28800) * 1000, connectedBy: s.uid, at: new Date().toISOString() })
    const devices = await refreshDevices(accId)
    await db().doc("house/tesla").set({ accounts: { [accId]: { by: s.uid, at: new Date().toISOString() } }, devices }, { merge: true })
    return back("connected")
  } catch (e) { return back("failed") }
}
export const config: Config = { path: "/api/tesla/callback", method: "GET" }
