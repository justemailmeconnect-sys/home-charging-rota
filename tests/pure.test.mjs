// Checks the app's pure functions in Node, with no browser and no database:
//   node tests/pure.test.mjs          (Node 22.18 or later; older Node 22 needs --experimental-strip-types)
// It loads the script from index.html, and netlify/lib/need.mts for the server's copy of the shared rules,
// and runs the same cases through both so the app and the 10pm alert never disagree.
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import * as server from '../netlify/lib/need.mts'

const root = fileURLToPath(new URL('..', import.meta.url))
const html = fs.readFileSync(root + 'index.html', 'utf8')
const src = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function skyScene'))
const ctx = vm.createContext({ console, Intl, Date, Math, JSON, Number, Map, Set, Promise, setTimeout, clearTimeout, String, Array, Object })
vm.runInContext(src, ctx)
const app = name => vm.runInContext(name, ctx)

let fail = 0
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (got !== undefined ? '  -> ' + got : '')); if (!ok) fail++ }
const ukParts = app('ukParts'), clock = ms => { const p = ukParts(ms); return String(p.hour).padStart(2, '0') + ':' + String(p.minute).padStart(2, '0') }
const mins = s => +s.slice(0, 2) * 60 + +s.slice(3)

/* ---- sun and moon over Blackburn, against published times (UK clock), 3 minutes either way ---- */
const sunTimes = app('sunTimes')
for (const [d, rise, set] of [['2026-11-28T12:00:00Z', '08:00', '15:55'], ['2026-06-21T12:00:00Z', '04:40', '21:45'],
  ['2026-12-21T12:00:00Z', '08:24', '15:51'], ['2026-03-29T12:00:00Z', '06:51', '19:42']]) {
  const t = sunTimes(Date.parse(d))
  check('sunrise ' + d.slice(0, 10), Math.abs(mins(clock(t.rise)) - mins(rise)) <= 3, clock(t.rise))
  check('sunset  ' + d.slice(0, 10), Math.abs(mins(clock(t.set)) - mins(set)) <= 3, clock(t.set))
}
const moonPhase = app('moonPhase')
check('full moon 24 Nov 2026', moonPhase(Date.parse('2026-11-24T15:00:00Z')).lit > .98)
check('new moon 9 Dec 2026', moonPhase(Date.parse('2026-12-09T00:00:00Z')).lit < .02)
const skyScene = app('skyScene')
for (const [hm, want] of [['03:00', 'Night'], ['06:00', 'Astronomical twilight'], ['06:45', 'Nautical twilight'], ['07:22', 'Blue hour'],
  ['07:42', 'Civil twilight'], ['08:05', 'Sunrise'], ['08:45', 'Golden hour'], ['10:00', 'Morning'], ['12:00', 'Midday'],
  ['14:30', 'Afternoon'], ['15:20', 'Golden hour'], ['15:52', 'Sunset'], ['16:35', 'Blue hour'], ['21:00', 'Night']]) {
  const sc = skyScene(Date.parse('2026-11-28T' + hm + ':00Z'), 'clear')
  check('28 Nov ' + hm + ' is ' + want, sc.moment === want, sc.moment)
}
check('daytime sky: dark text', !skyScene(Date.parse('2026-06-21T13:00:00Z'), 'clear').dark)
check('night sky: light text', skyScene(Date.parse('2026-11-28T21:00:00Z'), 'clear').dark)

/* ---- weather ---- */
const weatherKind = app('weatherKind'), weatherStrength = app('weatherStrength'), windPush = app('windPush')
for (const [c, w] of [[0, 'clear'], [1, 'fair'], [2, 'partly'], [3, 'overcast'], [45, 'fog'], [53, 'drizzle'], [57, 'sleet'],
  [63, 'rain'], [67, 'sleet'], [81, 'rain'], [73, 'snow'], [86, 'snow'], [95, 'storm'], [96, 'hail'], [99, 'hail'], [NaN, null]])
  check('code ' + c + ' -> ' + w, weatherKind(c) === w)
check('heavy rain is full strength', weatherStrength(65) === 1 && weatherStrength(61) < .5)
check('a westerly pushes east', windPush(70, 270) > .99)

/* ---- tonight's low: the app and the server agree ---- */
const hours = [], temps = []
for (let h = 0; h < 48; h++) {
  const day = h < 24 ? '2026-11-28' : '2026-11-29', hh = String(h % 24).padStart(2, '0')
  hours.push(day + 'T' + hh + ':00'); temps.push(h === 30 ? -1.4 : h === 10 ? -5 : 4 - (h % 24) / 10)   // -5 at 10:00 is outside the window
}
const lowApp = app('overnightLow')(hours, temps, '2026-11-28'), lowSrv = server.overnightLow(hours, temps, '2026-11-28')
check('overnight low found', lowApp && lowApp.min === -1.4 && lowApp.at === '06:00', JSON.stringify(lowApp))
check('overnight low: app and server agree', JSON.stringify(lowApp) === JSON.stringify(lowSrv))
check('no hours in the window gives null', app('overnightLow')(['2026-11-28T10:00'], [3], '2026-11-28') === null && server.overnightLow(['2026-11-28T10:00'], [3], '2026-11-28') === null)
check('week starts Monday (app and server)', app('weekOf')('2026-11-29') === '2026-11-23' && server.weekOf('2026-11-29') === '2026-11-23' &&
  app('weekOf')('2026-11-30') === '2026-11-30' && server.weekOf('2026-11-30') === '2026-11-30')

/* ---- who needs a charger most: the app and the server agree ---- */
const people = [
  { id: 'nida', soc: 22, early: true, notLeaving: false, weekN: 0 },
  { id: 'asif', soc: 41, early: false, notLeaving: false, weekN: 0 },
  { id: 'zainab', soc: 30, early: false, notLeaving: false, weekN: 2 },
  { id: 'raza', soc: 35, early: false, notLeaving: true, weekN: 0 },
  { id: 'dad', soc: 85, early: true, notLeaving: false, weekN: 0 },
  { id: 'ali', soc: 41, early: false, notLeaving: false, weekN: 0 }
]
const orderApp = app('rankNeed')(JSON.parse(JSON.stringify(people))).map(x => x.id).join(',')
const orderSrv = server.rankNeed(JSON.parse(JSON.stringify(people))).map(x => x.id).join(',')
check('ranking: app and server agree', orderApp === orderSrv, orderApp)
check('ranking: low and leaving early comes first', orderApp.startsWith('nida'), orderApp)
check('ranking: a full-enough car is left out', !orderApp.includes('dad'))
check('ranking: two nights this week drops Zainab below Asif', orderApp.indexOf('asif') < orderApp.indexOf('zainab'), orderApp)
check('ranking: not leaving counts against', orderApp.indexOf('raza') > orderApp.indexOf('asif'), orderApp)
check('constants agree', app('FULL_ENOUGH') === server.FULL_ENOUGH && app('FROST_AT') === server.FROST_AT)

/* ---- charging in the cold ---- */
const night = '2026-11-28'
vm.runInContext("currentNight = () => '" + night + "'", ctx)
const setWeather = low => vm.runInContext('weatherNow = ' + JSON.stringify({ kind: 'clear', at: Date.now(), night, low, lowAt: '06:00' }), ctx)
setWeather(12)
check('mild night: 90%', Math.abs(app('chargeEff')(night) - .9) < 1e-9)
setWeather(-5)
check('-5C night: 80%', Math.abs(app('chargeEff')(night) - .8) < 1e-9)
const cold = app('chargePlan')('nida', 'andersen-1', '23:30', '05:30', 20, night)
check('cold estimate says so', /allowing for −5°C$/.test(cold.text), cold.text)
check('other nights ignore tonight\'s low', Math.abs(app('chargeEff')('2026-11-30') - .9) < 1e-9)
check('the bill split is unchanged (no night given)', !/allowing/.test(app('chargePlan')('nida', 'andersen-1', '23:30', '05:30', 20).text))
check('frost temperature written with a minus sign', app('fmtTemp')(-0.6) === '−1°C' && app('fmtTemp')(0.4) === '0°C')

/* ---- battery colours ---- */
const tone = app('liquidTone')
check('battery colour bands', [[100,'green'],[80,'green'],[79,'blue'],[60,'blue'],[59,'purple'],[40,'purple'],[39,'maroon'],[20,'maroon'],[19,'red'],[0,'red']]
  .every(([v, t]) => tone(v) === t))

console.log(fail ? fail + ' failed' : 'all passed')
process.exit(fail ? 1 : 0)
