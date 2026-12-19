# Rightcast

Modern, minimal desktop widgets for Windows 11.

![A desktop with Rightcast widgets: clock, weather, calendar, system stats, music, alarms, email, to-do list and timer](docs/screenshot.png)

*Demo layout with sample data.*

## Use

- **Add widgets:** click the tray icon and pick from the gallery.
- **Change a widget:** right-click it on the desktop.
- **Arrange:** tray menu > Edit layout. Drag to move, pull the corner dot to resize, Esc when done. Widgets can be dragged between screens. Arrow keys nudge, Delete removes, Ctrl+Z undoes.
- **Layouts:** save the current desktop under a name and switch from the tray menu.
- **Alarms:** add the Alarm widget and press +. Pick days to repeat, or none to ring once. The PC has to be on and awake, and Rightcast running.
- **Email:** open the Email page in the main window and connect Google or iCloud with an app password. Both need two-factor sign-in turned on. Click an email to open it in your browser.

Everything is stored in `%APPDATA%\Rightcast`. Email app passwords are encrypted for your Windows account. Rightcast only reads your inbox and never marks or changes anything.

## Download

1. Get the zip from the [latest release](../../releases/latest) (64-bit Windows).
2. Extract it somewhere permanent and run `Rightcast.exe`.

The app isn't code-signed, so Windows may show "Windows protected your PC". Click **More info**, then **Run anyway**.

## Build and install from source

Needs [Node.js](https://nodejs.org) 22 or newer. Run this in the project folder, and again to update:

    npm run setup

This builds the app, installs it to `%LOCALAPPDATA%\Programs\Rightcast` and starts it. Dependencies and build output are kept in `%LOCALAPPDATA%\Rightcast-build`, outside this folder.

To uninstall: turn off "Start with Windows" in Settings, quit from the tray, then delete those two folders, `%APPDATA%\Rightcast` and the Start menu shortcut.

## Code

| Path | What it is |
| --- | --- |
| `src/shared/catalog.js` | Every widget type with its sizes and options |
| `src/ui/widgets/` | How each widget looks and behaves |
| `src/main/sources.js` | Live system data |
| `src/shared/alarms.js` | When alarms ring |
| `src/main/mail.js` | Email accounts and reading inboxes |
| `src/main/model.js` | Adding, moving, undo, layouts |
| `src/main/native.js` | Direct Windows calls |

To add a widget: add an entry to the catalog, and export a function with the same name from a file in `src/ui/widgets/`.

To work on the code, run `npm install` and `npx install-electron` first. Then `npm test` runs the tests and `npm start` runs from source.

Weather data by [Open-Meteo](https://open-meteo.com). Only the city you pick is sent.

## License

[MIT](LICENSE)
