# Notes for Claude

- The whole app is `index.html`. Keep markup, styles and script in that one file unless asked to split it.
- Design language: frosted glass over the live sky (Blackburn's real sun, moon and weather; see `applySky`). Use the tokens in the `:root` block; do not add colours outside them except the per-person colours in `PEOPLE` and the sky colours in `SKY`, `WEATHER` and `paintSky`.
- The sky's pure functions (`sunPosition`, `sunTimes`, `moonPhase`, `skyMoment`, `skyScene`, `weatherKind`) run on UK time like the rest; check them in Node against published Blackburn sunrise and sunset times after changing them.
- It is used mostly on phones. Check every change at about 400px wide.
- Never build HTML from stored data. Use the `h()` helper, which sets text only.
- Shared data comes from `claude.use("db")`. Subscribe once in `init()`; never write from a render function or a snapshot callback.
- Time logic runs on UK time. A night is named by its evening and turns over at 05:30, the end of the cheap window (`currentNight`); `off`, `span` and `nowOff` count minutes from midday of that night (`nowOff` is negative from 05:30 to midday). Run the pure functions in Node after changing them.
- The published artifact is "Home Charging Rota". Republishing replaces the live page for the whole household, so check before publishing.
