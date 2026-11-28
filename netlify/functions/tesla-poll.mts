/* Every 15 minutes: read battery levels from Tesla when they are due, within the monthly limit (see lib/tesla.mts). */
import type { Config } from "@netlify/functions"
import { readAll } from "../lib/tesla.mts"
export default async () => { await readAll() }
export const config: Config = { schedule: "*/15 * * * *" }
