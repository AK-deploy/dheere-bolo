# Dheere Bolo: proof of concept

A sticker and a QR code inside intercity buses. A passenger scans it, sees the bus's real speed on their own phone, and can report speeding with GPS proof.

https://github.com/user-attachments/assets/e95f9d82-8310-4230-b294-984126c8d1da

![The passenger page in five moments: pick the road, the speed, red over the limit, "Dheere bolo!" after 30 seconds, report sent](docs/phone.jpg)

![The seat sticker and the operator's scorecard](docs/sticker-scorecard.jpg)

![The home page](docs/home.jpg)

The pictures are of the running pages, on a ride with simulated GPS. Live: https://dheere-bolo.onrender.com

## 1. Theme and problem

Theme 1, Safer Speeds on Rural Roads and Highways (Road Safety Hackathon 2027, IIT Madras).

An intercity bus driver races on a rural highway. The passengers know and say nothing, nobody measures it, and the operator hears of it after a crash. In 2024, 3,855 bus occupants were killed, and buses killed 2,257 pedestrians and 4,485 two-wheeler riders (MoRTH, Road Accidents in India 2024, Tables 4.4 and 4.5).

## 2. Solution overview

- A sticker on the seat-back with a QR code that carries the bus number.
- The QR opens a web page: no app, no account, no phone number.
- The passenger taps the road sign that matches the road: 60, 90 or 100. The page shows the bus's speed from the phone's GPS. Above the limit it turns red; after 30 seconds it says "Dheere bolo!" and the phone buzzes.
- One tap saves a report: bus, time, distance, distance above the limit, top speed and the GPS trace.
- A scorecard page ranks buses by the share of distance above the limit.

## 3. How it works

- `sticker.html?bus=TS09Z1234` prints an A6 sticker whose QR code opens `ride.html?bus=TS09Z1234`, the passenger page.
- Tapping a road sign sets the limit and starts `navigator.geolocation.watchPosition`. The sign can be changed during the ride; each reading keeps the limit that was in force when it was taken.
- Speed counts as over the limit above 105 per cent of it (see section 5).
- The page asks the browser to keep the screen on, where the browser allows it.
- `ride.js` turns fixes into speed and distance. It uses the phone's own speed value when the phone gives one, otherwise distance over the last four seconds or so of positions, and shows nothing until it has three seconds of them.
- Readings it does not trust are thrown away and counted: accuracy worse than 35 m, jumps faster than 160 km/h, and gaps longer than 30 s (the phone slept).
- "Report" sends the ride to the server. With no signal, the report waits in the phone's storage and is sent when the phone is back online or the page is next opened.
- `server.js` (Node, built-in modules only) serves the pages and takes reports at `POST /api/reports`. It recomputes distance, distance above the limit and top speed from the trace with the same `ride.js`, reading by reading, ignoring any totals the phone sends. A ride longer than 3000 points is thinned before sending, so its server totals can differ a little from the phone's.
- The server stores one line per report in `DATA_DIR/reports.jsonl`: an id, the time received, bus, limit, start and end time, distance, distance above the limit, top speed and reading counts. It does not store the route or the IP address. Addresses are held in memory only, to limit each to 20 reports an hour.
- `scorecard.html` shows all reports sent to the server (`GET /api/scorecard`), worst bus first.

## 4. Setup and run

Needs Node 20 or newer. There are no dependencies to install.

```bash
npm start                    # http://localhost:3000/ride.html?bus=TS09Z1234
npm test                     # server checks and the speed and distance arithmetic
```

`PORT` (default 3000) and `DATA_DIR` (default `./data`) can be set in the environment. Location works on localhost and on https. `render.yaml` describes a free Render web service, and `.github/workflows/keep-awake.yml` calls its health check every 10 minutes. To use it on a phone, open `sticker.html?bus=<number>` on the hosted site and print it.

## 5. Data and components

- The phone's GPS, through the browser. No dataset is bundled.
- No model and no server-side dependency. Two bundled files come from others: `public/vendor/qrcode.js` (qrcode-generator 2.0.4, MIT) draws the QR code, and the typeface is Overpass (SIL Open Font License, `public/fonts/`).
- Hosting is meant for Render's free plan, with a GitHub Actions job to keep it awake.
- Speed limits are the maximum speeds for buses (passenger vehicles with nine or more seats, categories M2 and M3) in the Ministry of Road Transport and Highways notification S.O. 1522(E) of 6 April 2018: expressway 100 km/h, divided road of four lanes or more 90, roads within municipal limits 60, other roads 60. The same notification says no offence is registered within 5 per cent of the limit, and the page uses that tolerance.
- A State or local authority can set a lower limit. Those lower limits are not in this version.

## 6. Results, and where it fails

- `npm test` passes: the server accepts and recomputes a report, rejects bad ones, limits the rate and refuses path traversal; and in `ride.js`, distance and speed arithmetic, the 30-second rule, and the discarding of weak fixes, jumps and gaps. Those checks use hand-made positions, not a recorded ride.
- **Not done yet: no ride in a real bus.** Every run so far used simulated GPS in a browser. There are no accuracy numbers to report. We expect, and will measure by seat: weak GPS in aisle seats and under a metal roof, slower fixes at night in rural stretches with poor assisted GPS, and browsers that stop reading location when the screen locks.
- The free Render disk is not permanent: reports on the server are lost when it restarts or redeploys.
- Anyone can post to the server. Recomputing the totals does not prove a trace is real; a made-up trace would be counted. The rate limit relies on the forwarded address, which a determined sender can fake.
- Readings thrown away on the phone are not sent, so the server cannot say how many there were (its `badShare` covers only points it rejects itself).
- One ride can be sent by several passengers, and the server counts each.
- The road is chosen by the passenger from three signs, so the "above the limit" figure is only as right as that choice, and a lower State or local limit is not known to the page.
- The Hindi and Telugu lines on the sticker are machine-written and have not been checked by a native speaker.
- A report is evidence of the phone's speed, not of who was driving or why.
- The effect on crashes cannot be shown by this code. It needs a depot trial against a comparison depot.

## 7. Demo and pitch links

- Live: https://dheere-bolo.onrender.com (free server: the first load after a quiet spell can take a minute)
- Code: https://github.com/AK-deploy/dheere-bolo
- Film: https://vimeo.com/1258066703 (the pages in it are the real ones, photographed during a ride with simulated GPS; no real bus ride yet)
- Idea document and pitch deck: submitted with this entry.

## 8. Team

Asish Kumar and Akash Kumar.

## Credits

Idea of passenger stickers: Habyarimana and Jack, "Heckle and Chide", Journal of Public Economics 95 (2011). Crash figures: Ministry of Road Transport and Highways, Road Accidents in India 2024.
