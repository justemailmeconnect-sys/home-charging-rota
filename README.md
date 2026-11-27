# Home Charging Rota

A shared dashboard for a seven-car household with two Andersen chargers, two driveways and a Powerwall.

It shows:

- **Charging tonight** – tonight's charger bookings, first thing on the page.
- **Batteries** – the Powerwall and each car's battery level (entered by hand for now).
- **Driveway** – a live map of who is parked where, when each car leaves, and who is blocked in.
- **Coming up** – the nights after tonight, for booking ahead, with the cheap-rate window shaded. Two weeks show at first; "Show more nights" reaches about two months.

## Menu

On wide screens the section menu is a sidebar on the left. On phones it opens from the Menu button at the top left.

## How it is built

Everything is in one file, `index.html`: markup, styles and script. There is no build step.

It is published as a Claude artifact. Shared data lives in the artifact's built-in database, reached with `claude.use("db")`, so the page only shows live data when opened as the artifact. Opened as a plain file it renders, but stays empty and read-only.

### Data

| Path | Contents |
|---|---|
| `cars/{personId}` | `{ soc, updatedAt }` |
| `house/powerwall` | `{ soc, updatedAt }` |
| `house/layout` | `{ drives: [{ id, name, spaces, charger }] }` |
| `parking/{personId}` | `{ drive, slot, leave, updatedAt }` – slot 0 is nearest the road |
| `sessions/{id}` | `{ who, charger, drive, date, start, end, updatedAt }` |

A "night" runs midday to midday. A session's `date` is the day the night starts, so a 02:00 booking belongs to the evening before.

### Rules the page enforces

- Two bookings cannot overlap on one charger, and one car cannot hold both chargers at once.
- The charger cable reaches the garage-end space and the one behind it on each drive.
- A booking asks for the car's battery level now, the driveway and the charger. Saving it also updates that car's battery tile.
- Each charger's cable only reaches its own driveway, so the driveway and charger pickers stay matched.
- Booking a charger for tonight places that person in a free charging space on the chosen driveway. It never moves anyone else.
- A car is flagged "Blocked in" when someone nearer the road leaves later or has no leaving time.

## People, cars and chargers

These are constants at the top of the script (`PEOPLE`, `CHARGERS`). Edit them there.

The Andersens supply 22 kW. Each car's own limit is its `kw` in `PEOPLE`: Ali's Cayenne takes 22 kW, every other car 11 kW. Booking estimates use the slower of the car and the charger.

## Not built yet

- Live battery levels. Tesla (Fleet API) and Skoda (official API) are the straightforward ones; the Porsches and the Mini need more work or stay manual.
- Live Powerwall level.
- Running outside Claude. That needs hosting plus a database to replace the artifact's built-in one.
