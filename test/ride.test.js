// node test.js : checks the arithmetic with hand-made positions (geometry only, not a recorded ride).
const assert = require('node:assert');
const { Ride, metres } = require('../public/ride.js');

// 0.01 degrees of latitude is about 1,112 m.
assert.ok(Math.abs(metres({ lat: 17, lon: 78 }, { lat: 17.01, lon: 78 }) - 1112) < 2);

// Ten seconds apart, 250 m each: 90 km/h. Limit 80: all of it counts as over.
let r = new Ride({ bus: 'T1', limit: 80 });
for (let i = 0; i < 7; i++) r.push({ t: i * 10000, lat: 17 + (i * 250) / 111195, lon: 78, acc: 8, speed: null });
let s = r.summary();
assert.ok(Math.abs(s.lastKmh - 90) < 1, 'speed ' + s.lastKmh);
assert.ok(Math.abs(s.km - 1.5) < 0.01 && Math.abs(s.kmOver - 1.5) < 0.01);
assert.ok(s.overForS >= 30);

// The same ride at 70 km/h is never over.
r = new Ride({ bus: 'T1', limit: 80 });
for (let i = 0; i < 7; i++) r.push({ t: i * 10000, lat: 17 + (i * 194.4) / 111195, lon: 78, acc: 8, speed: null });
assert.strictEqual(r.summary().kmOver, 0);

// Weak fixes and impossible jumps are thrown away and counted, not used.
r = new Ride({ bus: 'T1', limit: 80 });
r.push({ t: 0, lat: 17, lon: 78, acc: 8, speed: null });
assert.strictEqual(r.push({ t: 5000, lat: 17.001, lon: 78, acc: 120, speed: null }), false);
assert.strictEqual(r.push({ t: 6000, lat: 17.5, lon: 78, acc: 8, speed: null }), false);
assert.strictEqual(r.summary().badFixes, 2);

// A long gap (phone asleep) adds no distance and no speed.
r = new Ride({ bus: 'T1', limit: 80 });
r.push({ t: 0, lat: 17, lon: 78, acc: 8, speed: null });
r.push({ t: 120000, lat: 17.02, lon: 78, acc: 8, speed: null });
assert.strictEqual(r.summary().km, 0);
// Within 5 per cent of the limit is not counted as over (93 at a limit of 90); 96 is.
for (const [kmh, over] of [[93, false], [96, true]]) {
  r = new Ride({ bus: 'T1', limit: 90 });
  for (let i = 0; i < 7; i++) r.push({ t: i * 10000, lat: 17 + (i * kmh / 3.6 * 10) / 111195, lon: 78, acc: 8, speed: null });
  assert.strictEqual(r.summary().overNow, over, kmh + ' km/h at 90');
}
// The road changes mid-ride: 90 km/h is over on a two-lane road (60) and not on a divided one (90).
r = new Ride({ bus: 'T1', limit: 60 });
for (let i = 0; i < 13; i++) r.push({ t: i * 10000, lat: 17 + (i * 250) / 111195, lon: 78, acc: 8, speed: null, limit: i < 7 ? 60 : 90 });
s = r.summary();
assert.ok(Math.abs(s.km - 3) < 0.01 && Math.abs(s.kmOver - 1.5) < 0.01, 'over ' + s.kmOver);
assert.strictEqual(s.overNow, false);
console.log('ride.js: all checks pass');
