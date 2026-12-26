# Dheere Bolo: proof of concept

A sticker and a QR code inside intercity buses. A passenger scans it, sees the bus's real speed on their own phone, and can report speeding with GPS proof.

## 1. Theme and problem

Theme 1, Safer Speeds on Rural Roads and Highways (Road Safety Hackathon 2027, IIT Madras).

An intercity bus driver races on a rural highway. The passengers know and say nothing, nobody measures it, and the operator hears of it after a crash. In 2024, 3,855 bus occupants were killed, and buses killed 2,257 pedestrians and 4,485 two-wheeler riders (MoRTH, Road Accidents in India 2024, Tables 4.4 and 4.5).

## 2. Solution overview

- A sticker on the seat-back with a QR code that carries the bus number.
- The QR opens a web page: no app, no account, no phone number.
- The page shows the bus's speed from the phone's GPS against the limit. Above the limit for 30 seconds it turns red and says "Dheere bolo!".
- One tap saves a report: bus, time, distance, distance above the limit, top speed and the GPS trace.
- A scorecard page ranks buses by the share of distance above the limit.

## 3. How it works

- `ride.html?bus=TS09Z1234` is the passenger page. It asks for location, then reads `navigator.geolocation.watchPosition`.
- `ride.js` turns fixes into speed and distance. It uses the phone's own speed value when the phone gives one, otherwise distance over time between fixes.
- Readings it does not trust are thrown away and counted: accuracy worse than 35 m, jumps faster than 160 km/h, and gaps longer than 30 s (the phone slept).
- "Report this ride" stores the ride on the phone, sends it to the server and opens the phone's share sheet with a one-line summary. If the send fails, the ride stays on the phone only. "Download my ride" saves the full trace as JSON.
- `server.js` (Node, built-in modules only) serves the pages and takes reports at `POST /api/reports`. It recomputes distance, distance above the limit and top speed from the trace with the same `ride.js`, ignoring any totals the phone sends. A ride longer than 3000 points is thinned before sending, so its server totals can differ a little from the phone's.
- The server stores one line per report in `DATA_DIR/reports.jsonl`: an id, the time received, bus, limit, start and end time, distance, distance above the limit, top speed and reading counts. It does not store the route or the IP address. Addresses are held in memory only, to limit each to 20 reports an hour.
- `scorecard.html` shows all reports sent to the server (`GET /api/scorecard`), and separately the rides stored on the device and ride files added by hand. Without the server it shows only the device part.

## 4. Setup and run

Needs Node 20 or newer. There are no dependencies to install.

```bash
npm start                    # http://localhost:3000/ride.html?bus=TS09Z1234
npm test                     # server checks and the speed and distance arithmetic
```

`PORT` (default 3000) and `DATA_DIR` (default `./data`) can be set in the environment. Location works on localhost and on https. `render.yaml` describes a free Render web service, and `.github/workflows/keep-awake.yml` calls its health check every 10 minutes. To use it on a phone, print the hosted page address with `?bus=<number>` as a QR code.

## 5. Data and components

- The phone's GPS, through the browser. No dataset is bundled.
- No third-party library or model. Hosting is meant for Render's free plan, with a GitHub Actions job to keep it awake.
- Speed limits in this version are three placeholder values chosen by hand on the page (highway 80, expressway 100, town 60). They are not yet the notified limits for buses by road class and state; that table is the next piece of work.

## 6. Results, and where it fails

- `npm test` passes: the server accepts and recomputes a report, rejects bad ones, limits the rate and refuses path traversal; and in `ride.js`, distance and speed arithmetic, the 30-second rule, and the discarding of weak fixes, jumps and gaps. Those checks use hand-made positions, not a recorded ride.
- **Not done yet: no ride in a real bus.** There are no accuracy numbers to report. We expect, and will measure by seat: weak GPS in aisle seats and under a metal roof, slower fixes at night in rural stretches with poor assisted GPS, and browsers that stop reading location when the screen locks.
- The free Render disk is not permanent: reports on the server are lost when it restarts or redeploys.
- Anyone can post to the server. Recomputing the totals does not prove a trace is real; a made-up trace would be counted. The rate limit relies on the forwarded address, which a determined sender can fake.
- Readings thrown away on the phone are not sent, so the server cannot say how many there were (its `badShare` covers only points it rejects itself). The device table does show them.
- One ride can be sent by several passengers, and the server counts each.
- The limit is chosen by the passenger from three options, so the "above the limit" figure is only as right as that choice.
- A report is evidence of the phone's speed, not of who was driving or why.
- The effect on crashes cannot be shown by this code. It needs a depot trial against a comparison depot.

## 7. Demo and pitch links

- Live: https://dheere-bolo.onrender.com (free server: the first load after a quiet spell can take a minute)
- Code: https://github.com/AK-deploy/dheere-bolo
- Idea document, pitch deck and demo video: submitted with this entry. The video shows the software with simulated GPS, not a real bus ride.

## 8. Team

Asish Kumar and Akash Kumar.

## Credits

Idea of passenger stickers: Habyarimana and Jack, "Heckle and Chide", Journal of Public Economics 95 (2011). Crash figures: Ministry of Road Transport and Highways, Road Accidents in India 2024.
