# GreenWave

A phone app that learns the traffic lights in your town, then tells you a
speed that gets you to the next light on green. It never tells you to go
over your speed limit.

## Put it on your phone (free, about 10 minutes)

GPS only works when the app is opened from an https:// web link.
GitHub Pages gives you one for free.

1. Unzip this file. Keep all the files together.
2. Go to github.com and make a free account.
3. Tap **+** then **New repository**. Name it `greenwave`. Pick **Public**. Tap **Create repository**.
4. Tap **uploading an existing file**. Pick all the files from this folder. Tap **Commit changes**.
5. Open **Settings** then **Pages**. Under **Branch**, pick `main` and tap **Save**.
6. Wait 1 to 2 minutes. Open `https://YOUR-GITHUB-NAME.github.io/greenwave/` on your phone.
7. Add it to your home screen:
   - iPhone (Safari): Share button, then **Add to Home Screen**.
   - Android (Chrome): the 3 dots, then **Add to Home screen** or **Install app**.

## Use it

1. **Map** tab: tap **Find lights in town**. It loads every traffic light near you from OpenStreetMap.
2. Put the phone in a mount and turn the volume up. Then tap **Start driving** on the **Drive** tab. Menus hide while you drive.
3. One glance tells you what to do. Each instruction has its own color and shape:
   - **Green, check mark, "Hold 30"**: keep this speed, you'll get a green.
   - **Yellow, arrow, "Speed up to 35"** or **"Ease off to 25"**: change speed a little.
   - **Red, stop shape, "Coast"**: you won't make this one.
   - **Red, warning triangle, "Be ready to stop"**: the green is about to end.
   - **Grey, dotted circle, "Drive as normal"**: it's still learning this light.
4. At night (or on very dark days) the screen goes black with colored words, so it doesn't glare.
5. To end a drive, press and hold **Hold to end drive** for 1 second. A quick tap won't end it.
6. It learns by itself. Each time you wait at a light and pull away, or drive through on green, it takes a note.
7. Faster way: on the **Watch** tab (as a passenger, or parked), tap the arrow for the way cars go, then tap **Turned green** and **Turned yellow** each time the light changes, for 2 or 3 rounds.
8. Try **Try a demo drive** on the Drive tab to see how it works without driving.
9. After a drive, hold **End**. It shows how many lights you made on green and the time you saved by not sitting at reds.

## Extras

- **Route**: Map tab, tap **Go to…** and type a place. Or press and hold a spot on the map. Instructions then follow your route, including the lights where you turn.
- **Side streets**: Settings → **Use side streets when quicker** (off). With a route, it compares up to 3 ways, adds the time you'd likely sit at red lights, and takes the quickest. That may be through neighborhoods. It says so when it picks another way.
- **Right on red**: with a route, if you turn right at a light that will be red, it says so instead of making you slow down for a green. Settings → **Right on red is OK where I drive**. Only where legal. Always stop fully first.
- **Green about to end**: it always warns you and shows the seconds left.
- **While approaching yellows** (Settings): **Chill** says "Be ready to stop". **Aggressive** says "Make the green" when you can get there before yellow at or under the limit (or the 30 mph / 50 km/h guess where the map has no limit).
- **Show the faster option** (Settings, off): next to the instruction, also shows how fast you'd need to go to make an earlier green, like "or 30 mph for the earlier green". It never shows a number over the limit; then it says "Sooner needs over the limit".
- **Countdowns** are big, with a ring that empties as the seconds run out.
- **Slowest speed I'll drive** (Settings): a number (like 20 mph) and a % of the speed limit. Instructions never ask for less than either. Where the limit is at or under your number, only the % counts.
- **Slow traffic**: Settings → **Notice slow traffic I'm in** (on). If you can't get near the limit, instructions stick to what traffic allows and leave time for the queue at the light.
- **Live traffic ahead** (optional): get a free key at developer.tomtom.com, paste it in Settings, tap **Check**. The app then asks TomTom about the road just before each light (your spot near the light is sent to TomTom). It asks at most once every 15 seconds and caps itself at 2,000 a day, to stay inside the free allowance.
- **Screen stays on** while driving or watching a light. Settings → **Keep the screen on**. If your phone still locks, turn off Auto-Lock in the phone's settings while you drive.
- **Speed limits** come from the map. If the map has none, the limit sign shows -- and instructions guess 30 mph (50 km/h). Tap the sign, or a light on the map, to add or fix its limit. Your fix always wins.
- **Deleted lights stay deleted**, even when you tap **Find lights in town** again.
- **Turn the phone sideways** for a wide layout.

## Share with other drivers (coming soon)

In Settings these sit behind yellow "under construction" tape until you set up a free Cloudflare server. Steps: `server/README.md`.
When it's done you only paste its address into `config.js`.

- **Share with other GreenWave drivers**: your speed limit fixes, light names, deleted lights and the light timings your phone learned go to the server. You get everyone else's for your area. Your own fixes always win. Shared timings are checked against what your phone sees. If they're wrong for you, they're not used.
- Speed limits from others: one person is enough. A raised limit is only used if it's at most about 20 mph (32 km/h) above the map's.
- **Drive together**: if another GreenWave driver is right behind you on the same road, you may be asked to go a little faster (never over the limit), so they make the green too. It says "for the driver behind". Only distance and speed are passed between phones, never where anyone is.
- **Report a problem**: tap a light, then **Report a problem** (for example, a wrong or abused speed limit). It goes to you as the owner: to your email or link in `config.js`, and to the server's list. How to look at reports and block someone: `server/README.md`.
- Never sent: your drives, your routes, where you are (only a spot rounded to about 100 m to ask for your area).

## Good to know

- Instructions aim for the speed limit when that makes the green. They never say to go over it.
- At a red, it counts down only until the last 5 seconds. Then it says "Go on green only", so nobody starts on the app's guess.
- Tapping the screen while moving shows "Eyes on the road". Passenger buttons are off unless you turn them on in Settings.

- It works best on lights with a steady rhythm. Lights that react to cars, or change their timing by time of day, take longer to learn.
- Everything is saved on your phone only (unless you turn on sharing, see above). Use **Settings → Save a backup file** now and then. (Your TomTom key is not put in the backup.)
- It checks itself. If a light starts getting it wrong, it stops giving instructions there and relearns.
- Route, search and live traffic need signal. Route uses free OpenStreetMap routing (routing.openstreetmap.de, or OSRM), search uses Photon.
- Safety: don't touch the phone while driving. The real light, the speed limit and the road always come first.

## Files

- `index.html` – the whole app (screens, timing math, GPS, map)
- `config.js` – your server address and contact email for problem reports (server blank for now)
- `sw.js` – lets the app open with no signal
- `version.js` – the version number. Bump it on every release so phones pick up the new files
- `manifest.webmanifest`, `icon*.png`, `icon.svg` – home screen name and icon
- `leaflet.js`, `leaflet.css` – the map library (Leaflet 1.9.4, BSD-2 license)
- `server/` – the optional sharing server for Cloudflare (`worker.js`, `wrangler.toml`, setup steps in `README.md`)

Map data and tiles © OpenStreetMap contributors. Weather for the Auto look: Open-Meteo. Search: Photon by Komoot. Routes: OSRM. Live traffic (optional): TomTom.
