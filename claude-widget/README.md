# Daycount widget for the Claude app

A Home Screen and Lock Screen widget for iPhone and iPad. It needs the Claude app on iOS 26.4 or later.

- `widget.js`: the whole widget. State, actions and one layout for each size.
- `widget.json`: its name, purpose and settings.

## Use it

These files do not install themselves. In the Claude app, ask: "Make a Home Screen widget from claude-widget/ in github.com/wesmelon/daycount". Claude checks the files and makes a private widget in your account. Then add Widgets from Claude to your Home Screen and choose Daycount.

Set your habits in Edit Widget → Habits: names such as `Reading, Yoga`, or the line that the app copies under Backup & settings → Claude widget, which carries your current streaks over.

## Change it

Edit `widget.js` here, then ask Claude to update your widget from this folder. Keep the keys of `initialState` (`log`, `no`, `focus`, `taps`), because check-ins are stored under them. The web app reads the link that `linkOf` builds and writes the line that `parse` reads: `streaks/widget.test.mjs` runs both sides together.
