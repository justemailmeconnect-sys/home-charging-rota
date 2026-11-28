/* Every 30 minutes: the Enyaq's battery level from Škoda (2 of Škoda's 20 requests an hour). */
import type { Config } from "@netlify/functions"
import { readSkoda } from "../lib/skoda.mts"
export default async () => { try { await readSkoda() } catch (e) { console.error(e) } }
export const config: Config = { schedule: "7,37 * * * *" }
