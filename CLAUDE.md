# Notes for Claude

- The whole app is `index.html`. Keep markup, styles and script in that one file unless asked to split it.
- Design language: frosted glass over a warm background. Use the tokens in the `:root` block; do not add colours outside them except the per-person colours in `PEOPLE`.
- It is used mostly on phones. Check every change at about 400px wide.
- Never build HTML from stored data. Use the `h()` helper, which sets text only.
- Shared data comes from `claude.use("db")`. Subscribe once in `init()`; never write from a render function or a snapshot callback.
- Time logic uses a midday-to-midday night (`off`, `span`, `currentNight`). Run the pure functions in Node after changing them.
- The published artifact is "Home Charging Rota". Republishing replaces the live page for the whole household, so check before publishing.
