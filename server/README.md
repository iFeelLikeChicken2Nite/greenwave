# GreenWave server (optional, for later)

The app works fine without this. The server adds two things:

- **Shared layer**: speed limit fixes, light names, deleted lights and learned light timings, shared between GreenWave users.
- **Drive together**: phones near each other on the same road learn only how far behind or ahead another GreenWave driver is, so the leader can be asked to speed up a little for the one behind. No positions are passed on and nothing is stored.

It runs on Cloudflare's free plan (Workers + D1 database + Durable Objects).

## Set it up (about 15 minutes)

1. Make a free account at dash.cloudflare.com.
2. Make the database: **Storage & Databases → D1 SQL Database → Create**. Name it `greenwave`. Open it and copy its **Database ID**.
3. On GitHub, open `server/wrangler.toml` in your GreenWave repo. Click the pencil, replace `PASTE-YOUR-D1-DATABASE-ID-HERE` with the ID, and commit.
4. In Cloudflare: **Workers & Pages → Create → Import a repository**. Pick your GreenWave repo.
   - Project name: `greenwave-share`
   - Root directory (under advanced settings): `server`
   - Deploy command: leave it as `npx wrangler deploy`
   - Click **Deploy**.
5. Add a secret: open the new worker → **Settings → Variables and Secrets → Add**.
   - Type: **Secret**
   - Name: `SECRET`
   - Value: a long random password you don't use anywhere else (you never need to type it again).
   - Save and deploy.
6. Copy the worker's address. It looks like `https://greenwave-share.yourname.workers.dev`. Open it: it should say "GreenWave server is running."
7. On GitHub, open `config.js` (in the main folder) and put the address in:
   `window.GW_SHARE = 'https://greenwave-share.yourname.workers.dev';`
   Optional: put your email or a contact link in `window.GW_CONTACT` so users can report problems.
8. Open the app on your phone, close it, and open it again (so it picks up the new settings).
9. In the app: **Settings → Share with other drivers** → turn on **Share with other GreenWave drivers**. Turn on **Drive together** too if you want it.
   The yellow "under construction" tape over these options goes away once the address is in `config.js`.

Optional, after it works: in `server/wrangler.toml`, set `ORIGIN` to your app's address (like `https://yourname.github.io`) so only your app can use the server.

## Settings you might change

- `MIN_AGREE` in `wrangler.toml`: how many different people must agree on a fix before others get it. It is `1` now.
- Raised speed limits from other drivers are only used if they are at most about 20 mph (32 km/h) above the map's limit. To change that, edit `SHARED_LIM_UP` in `index.html` (in meters per second: 9 ≈ 20 mph).
- Daily limits per phone: 400 updates, 20 problem reports. These are in `worker.js` (search for `spend(`).

## Handle "Report a problem"

Reports land in two places: your email or link (if `GW_CONTACT` is set) and the `flag` table in the database.

To look at them, go to **Storage & Databases → D1 → greenwave → Console** and paste one of these.

1. See the newest reports:
   ```sql
   SELECT id, date(day * 86400, 'unixepoch') AS day, lid, lat, lon, what, note FROM flag ORDER BY id DESC LIMIT 50;
   ```
2. See who set a speed limit at a light (use the light ID from the report). `val` is in meters per second; multiply by 2.237 for mph or by 3.6 for km/h:
   ```sql
   SELECT who, val, date(day * 86400, 'unixepoch') AS day FROM rep WHERE lid = 'LIGHT-ID' AND k = 'lim';
   ```
3. See speed limits people set near a spot (change the numbers to the report's lat and lon, ± about 1 km):
   ```sql
   SELECT who, lid, val FROM rep WHERE k = 'lim' AND lat BETWEEN 40.70 AND 40.72 AND lon BETWEEN -74.02 AND -74.00 ORDER BY who;
   ```
4. Remove one person's speed limit at one light:
   ```sql
   DELETE FROM rep WHERE lid = 'LIGHT-ID' AND k = 'lim' AND who = 'WHO';
   ```
5. Block a person. Everything they sent is hidden at once, and new reports from them are ignored:
   ```sql
   INSERT OR IGNORE INTO ban (who, day) VALUES ('WHO', 0);
   ```
6. Unblock them:
   ```sql
   DELETE FROM ban WHERE who = 'WHO';
   ```
7. Clear a report you've handled:
   ```sql
   DELETE FROM flag WHERE id = 12;
   ```

`who` is a scrambled ID, not a name. The server never knows who anyone is.

## What it stores

- Fixes and timings: the light's ID and spot, the value, the day, and the scrambled phone ID. Old ones go after a year.
- Problem reports: the light, the spot rounded to about 10 m, the note and the scrambled ID.
- Drive together: nothing. Positions live in memory for a few seconds only.
- Never: drives, routes, where anyone is, names or emails.

## Free plan limits

Cloudflare's free plan allows about 100,000 server requests a day. A phone uses a handful per drive for sharing. With **Drive together** on, each phone sends a small update every 2 seconds while driving; Cloudflare counts 20 of those as 1 request. That's roughly 90 requests per hour of driving, so on the order of 1,000 hours of shared driving a day before the free plan runs out.

If a free daily limit runs out, sharing and Drive together just pause until the next day (midnight UTC). The app itself keeps working.
