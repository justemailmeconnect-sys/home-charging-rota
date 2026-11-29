# Home Charging Rota

A shared dashboard for a seven-car household with two Andersen chargers, two driveways and a Powerwall.

It shows:

- **Notes and alerts** – small pinned post-its in one row you swipe across, above tonight's chargers: alerts (peach) for you, notes (yellow) for everyone. Tap + Note to write one. Each note disappears 16 hours after it is written.

- **Charging tonight** – a drawing of each charger. Tap a free one, pick your name and enter your battery level to book it for tonight. Underneath, **Booked ahead** lists everyone scheduled for the next two weeks by night. A booking made ahead moves up into tonight's chargers when its night comes.
- **Batteries** – the Powerwall and each car's battery level (entered by hand for now).
- **Driveway** – a live map of who is parked where, when each car leaves, and who is blocked in.
- **Coming up** – the nights after tonight, each with the same charger pictures. Tap a free charger to book that night. Two weeks show at first; "Show more nights" reaches about two months.

## The sky

The background is the real sky over Blackburn, worked out on each phone and repainted once a minute:

- **Sun and moon** – the sun's height and position come from Blackburn's latitude and longitude, so sunrise and sunset match the published times all year (08:00 and 15:56 on 28 November, 04:40 and 21:45 at midsummer). The moon shows its real phase at night.
- **Moments** – night, astronomical twilight (sun 18° to 12° below the horizon), nautical twilight (12° to 6°), blue hour (6° to 4°), civil twilight, sunrise or sunset, golden hour (up to 6° above), morning, midday and afternoon. Each has its own sky colours, set in `SKY` in the script. A line under the greeting names the moment and the next sunrise or sunset.
- **Weather** – `netlify/functions/weather.mts` reads the Blackburn weather, temperature, wind and tonight's low from Open-Meteo (free, no key) every 30 minutes and saves `house/weather`, which every phone follows. A phone asks Open-Meteo itself only if that reading is over 90 minutes old. A reading over 3 hours old is ignored and the sky shows clear. The temperature now shows in the line under the greeting.
- **Weather in motion** (`weatherFx`) – drizzle, rain, sleet, snow and hail fall behind the glass, as light, moderate or heavy as the forecast says, slanted by the wind. Hail bounces once off the ground. Fog banks drift slowly sideways. Thunderstorms flash with lightning every 5 to 14 seconds, at most two flashes per strike. The falling weather is one canvas drawn up to 30 times a second, only while something is falling, and it stops while the app is in the background. Phones set to reduce motion get a still picture and no flashes.
- **After dark** – from blue hour to the first light of dawn, text on the sky turns light and the glass panels firm up so the dark text in them stays readable.

## Menu

On wide screens the section menu is a sidebar on the left. On phones it opens from the Menu button at the top left.

## How it is built

Everything is in one file, `index.html`: markup, styles and script. There is no build step.

It runs as an installable web app at https://home-charging-rota.netlify.app, with its shared data in Firebase (Firestore). Opened as a plain file it renders, but stays empty and read-only.

An earlier version ran as a Claude artifact with Claude's built-in database. That version is retired: the artifact now only points people to the app, and opened inside Claude the page shows the same notice. Its old data (test battery levels from 27 November, no bookings) was left where it was.

### Data

| Path | Contents |
|---|---|
| `members/{viewerId}` | `{ person, at }` – which person each account is, picked once on first open |
| `notes/{viewerId}` | `{ items: { noteId: { text, person, at } } }` – each person's notes |
| `cars/{personId}` | `{ soc, updatedAt, by, prev, seen }` – `by` is who entered it, `prev` the level before; the car's owner is told when someone else changed it until they tap That is right (`seen`) |
| `house/powerwall` | `{ soc, updatedAt }` |
| `house/layout` | `{ drives: [{ id, name, spaces, charger }] }` |
| `parking/{personId}` | `{ drive, slot, leave, updatedAt }` – slot 0 is nearest the road; `leave` is a time, or `none` for not leaving |
| `bookings/{viewerId}` | `{ items: { bookingId: { who, charger, drive, date, start, end, updatedAt } } }` – each person's own bookings |
| `sessions/{id}` | `{ who, charger, date, start, end, updatedAt }` – older bookings, read only |
| `house/weather` | `{ code, temp, windSpeed, windFrom, night, low, lowAt, at }` – written every 30 minutes by `netlify/functions/weather.mts` |

A "night" runs midday to midday. A session's `date` is the day the night starts, so a 02:00 booking belongs to the evening before.

### Rules the page enforces

- The first time someone opens the rota they pick their name from `PEOPLE`. It is fixed for their account after that, and a name someone else already has cannot be picked.
- Opening the rota asks for that person's charge level (compulsory, an estimate within 10% is fine) unless they entered it in the last 5 hours. It also asks whether the car is at home or out, and takes it off the driveway if it is out.
- Bookings use the person's own name. Only the owner can book for someone else.

- Every booking is the whole cheap window, 23:30 to 05:30. One booking per charger per night, and one charger per car per night.
- A booking claims its slot in `slots/{date}_{charger}` under a short lease first, so two people cannot book the same charger at the same moment.
- People can release their own booking (any time for a later night, until 22:00 for tonight). Only the owner can change or remove anyone else's.
- Weeks run Monday to Sunday. After 2 nights in a week, booking another asks the person to check others first; 4 is the most. Bookings open 14 nights ahead. The owner is exempt.
- Estimates use each car's usable battery (`kwh` in `PEOPLE`) and the slower of car and charger, at 90% efficiency. The house has three-phase supply, so both chargers can run at once.
- The owner sees an Owner section: reset someone's name, a monthly usage and bill split (estimated from bookings at `CHEAP_P_PER_KWH`), and backup downloads.
- Once made, a booking can only be changed or removed by the rota's owner, or released by the person who made it. Each person's bookings sit in their own `bookings/{viewerId}` document. The artifact's access rules let only that person and the owner write it, so nobody else can remove a booking. The page itself only offers change and remove to the owner.
- The charger cable reaches the garage-end space and the one behind it on each drive.
- A booking asks for the car's battery level now, the driveway and the charger. Saving it also updates that car's battery tile.
- Each charger's cable only reaches its own driveway, so the driveway and charger pickers stay matched.
- Booking a charger for tonight places that person in a free charging space on the chosen driveway. It never moves anyone else.
- From 22:00 until the cheap window ends, if a charger is still free tonight, the page prompts anyone under 30% with nothing booked, with a button that books them straight in.
- **Who needs a charger most tonight**: from midday until the cheap window ends, while a charger is free, Charging tonight ranks everyone with a known battery level and nothing booked tonight, one per free charger plus who is next. Score: 100 minus the battery level, +15 for leaving before 09:00 tomorrow, −10 for not leaving, −8 for each night already charged this week (Monday to Sunday). Cars at 80% or more are left out. The person at the top sees Book me; the owner can book anyone from there. The 10pm alert uses the same ranking (`netlify/lib/need.mts`).
- **Frost**: when tonight's forecast low (18:00 to 09:00) is 2°C or colder, a post-it from 4pm says to set the car to warm up before leaving. It can be dismissed for the night. At 10pm, anyone parked with a leaving time before 10am also gets an alert.
- **Charging in the cold**: tonight's estimates allow for the forecast low. Charging is taken as 90% efficient at 10°C or warmer, falling to 80% at −5°C, and the estimate says "allowing for −2°C". The bill split keeps the plain 90%.
- The driveway clears every day at 15:00 (`DRIVE_RESET`): positions entered before the latest 3pm are ignored, so everyone's screen clears at once with nothing running in the background. After the reset, people whose car is not on the map are asked "Where is your car?" once per phone.
- Parking a car needs a leaving time, or Not leaving.
- Anyone who has picked their name can park any car in any space, move a car, or take one off the driveway with the Remove button in the parking dialog. Parking a car into a taken space takes the car that was there off the driveway. When someone moves or removes another person's car (including by booking them into tonight's charging space), that person's parking record gets `movedBy`/`movedAt`, and they get an alert. Your own car needs a leaving time or Not leaving; moving someone else's keeps the leaving time they set. The next time they open the rota they see "Nida moved your car" with their new position, and their car is labelled until they tap Looks good (`reviewed: true`). A car taken off is stored as `removed: true` until they review it. The page cannot send push notifications to other people's phones.
- Someone who is blocked in sees "You are blocked in" when they open the rota, naming who is in the way (not leaving, no leaving time, or leaving later), with a button that drafts a note to them. Sorted hides it on that phone until the situation changes.
- A car is flagged "Blocked in" when someone nearer the road leaves later or has no leaving time.

## People, cars and chargers

These are constants at the top of the script (`PEOPLE`, `CHARGERS`). Edit them there. Next to each person's name is their car maker's badge (Tesla, Škoda, MINI, Porsche), picked from the car's `model` by `BRAND`. The marks are inlined from Simple Icons (CC0 drawings; the marks themselves are the makers' trademarks), and each is shown on a small white disc: the Teslas in their car's own paint (Asif blue, Zainab red, Raza black), the others in their maker's colour. The Porsche crest is coloured in gold, red and black underneath the same drawing. Each charger has a `finish` for its drawing: Andersen 1 is `walnut` (walnut front, stone body), Andersen 2 is `black` (gloss black front, black body). Both are drawn as the Andersen Quartz (172 x 286 mm): the facia band down the front with its three grooves and pressed-in ANDERSEN, the body colour wrapping round the sides and bottom corners, a sloped lip over the black underside where the cable comes out (the status light runs along that lip), and the backplate just showing behind. Each person also has `model` (the top-down outline on the driveway: model3, enyaq, enyaq-coupe, mini, cayenne, taycan, drawn to real length and width) and `paint` (the car's real colour: Asif's Tesla blue, Zainab's red, the rest black).

The Andersens supply 22 kW. Each car's own limit is its `kw` in `PEOPLE`: Ali's Cayenne takes 22 kW, every other car 11 kW. Booking estimates use the slower of the car and the charger.

## The standalone app

`index.html` runs as an installable app on its own web address, with Firebase as its database. Opened inside Claude it only shows a notice pointing to the app.

- `public/` holds the app files: `manifest.webmanifest` (name, icon, full screen), `sw.js` (starts offline, fetches the newest page first so updates arrive on next open), `icons/`, and `firebase-config.json` (the Firebase web config, which is not secret).
- `netlify.toml` copies `index.html` into `public/` and publishes it.
- `firestore.rules` are the database rules. People sign in anonymously and join once with the household code kept in `config/secret`, which nobody can read; only the rules compare against it. `config/owner {uids}` lists the owner's phones.
- Android: open the link in Chrome and tap Install. iPhone: open it in Safari, Share, Add to Home Screen, then open the icon and join.

## Push notifications (standalone app)

- Each phone turns alerts on from a post-it or the menu (a tap is required; on iPhone only from the Home Screen app, iOS 16.4+). Its Firebase Cloud Messaging address is saved in `pushTokens/{uid}` with the person.
- After a change someone else should hear about, the app calls `POST /api/notify` (`netlify/functions/notify.mts`) with its Firebase sign-in token: `moved` (owner moved your car), `battery` (someone changed your level), `note` (new note, to everyone else), `parked` (anyone newly blocked in, once per situation, tracked in `notifyState/{person}`). The function checks each claim against the database before sending.
- `netlify/functions/evening.mts` runs at 10pm London: if a charger is free, the people who need it most (one per free charger, by the ranking above) hear they are first in line; if frost is forecast, anyone parked to leave before 10am is told to set their car to warm up; the owner gets a one-line summary of tonight, with who is suggested and any frost.
- The server signs in to Firebase with `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` (Netlify environment variables, Functions scope). The web push key goes in `public/firebase-config.json` as `vapidKey`.
- `netlify/lib/rota.mts` repeats a few constants from `index.html` (people, chargers, LOW, cheap window, 3pm reset); keep them in step.

## Tesla (standalone app)

Read-only battery levels for the Teslas and the Powerwall through the Tesla Fleet API (EU region).

- `public/.well-known/appspecific/com.tesla.3p.public-key.pem` is the public key Tesla requires on the domain. Its private half was never kept: reading data does not use it.
- Netlify environment variables (Functions scope): `TESLA_CLIENT_ID`, `TESLA_CLIENT_SECRET`.
- The owner taps Connect a Tesla account in the Owner section (`/api/tesla/start`, then Tesla's sign-in, then `/api/tesla/callback`). Tokens are kept in Firestore `tesla/{account}`, which no app user can read. `house/tesla` holds the device list, which person each car feeds (`map`), and the month's usage.
- `netlify/functions/tesla-poll.mts` runs every 15 minutes and reads only what is due. Sleeping cars are never woken.
- **Never charged:** every Fleet API request goes through `teslaFetch()`, which counts it in `teslaUsage/{YYYY-MM}` and refuses past 85% of `MONTHLY_BUDGET` (1200, so 1,020 requests). From 60% it slows to saving mode. Change the budget in `netlify/lib/tesla.mts` once Tesla's dashboard shows the real cost per request.
- Cars fed by Tesla skip the opening charge question while their reading is under a day old; tiles say "From Tesla".

## Škoda (standalone app)

Read-only battery level for the Enyaq through Škoda's free MyŠkoda Public API (personal use).

- The owner creates an API key in the MyŠkoda app (Manage API keys, version 8.16+, with the Enyaq selected) and pastes it with the VIN in the Owner section. `/api/skoda/key` checks it with Škoda and keeps it in Firestore `skoda/key`, which no app user can read.
- `netlify/functions/skoda-poll.mts` reads at :07 and :37 each hour (Škoda allows 20 an hour). Every request sends `X-API-Key` to `GET /api/v1/vehicles/{vin}`.
- Škoda's docs do not name the battery field, so `findSoc()` looks for it (known names first, never a limit or target) and records which field it used in `house/skoda`. If none is found, the Owner section lists the fields Škoda sent.
- Keys expire: `house/skoda.expiresAt` comes from Škoda's `X-API-Key-Expires-At` header, and the Owner section warns a week before.

## Not built yet

- Live battery levels for the Mini (BMW CarData, free, 50 requests a day). The Porsches have no official API; they stay manual unless a paid service such as Smartcar is used.

## Tests

`node tests/pure.test.mjs` checks the pure functions with no browser or database: sunrise and sunset against published Blackburn times, the moon, the twilight moments, weather codes, tonight's low, the ranking and charging in the cold. It runs the shared rules through both `index.html` and `netlify/lib/need.mts` so the app and the 10pm alert agree.
