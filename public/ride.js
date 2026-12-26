// The ride: turns GPS fixes into speed, distance and distance above the limit.
// Works in the browser and in Node (for the tests).
(function (root) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  function metres(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  /** Fixes worse than this many metres are thrown away and counted. */
  const MAX_ACC_M = 35;
  /** A jump faster than this is a GPS glitch, not a bus. */
  const MAX_KMH = 160;

  class Ride {
    constructor({ bus, limit }) {
      this.bus = bus; this.limit = limit;
      this.fixes = []; this.bad = 0; this.km = 0; this.kmOver = 0; this.maxKmh = 0;
      this.lastKmh = null; this.overSince = null; this.lastT = null;
    }
    push(f) {
      if (!(f.acc <= MAX_ACC_M)) { this.bad++; return false; }
      const prev = this.fixes[this.fixes.length - 1];
      let kmh = null, d = 0;
      if (prev) {
        const dt = (f.t - prev.t) / 1000;
        if (dt <= 0) return false;
        d = metres(prev, f);
        // Speed over the last four seconds or so, not between two fixes a second apart: one
        // late fix would otherwise read as a burst of speed.
        let base = prev;
        for (let i = this.fixes.length - 1; i >= 0 && f.t - this.fixes[i].t <= 6000; i--) {
          base = this.fixes[i];
          if (f.t - base.t >= 4000) break;
        }
        kmh = (metres(base, f) / ((f.t - base.t) / 1000)) * 3.6;
        // Under three seconds of positions is too little to trust: show nothing yet rather than a spike.
        if (f.t - base.t < 3000) kmh = null;
        // A gap of more than 30 s means the phone slept: do not invent the speed in between.
        if (dt > 30) { kmh = null; d = 0; }
      }
      // The phone's own Doppler speed is better than position differences when it gives one.
      if (typeof f.speed === 'number' && f.speed >= 0) kmh = f.speed * 3.6;
      if (kmh !== null && kmh > MAX_KMH) { this.bad++; return false; }
      this.fixes.push({ t: f.t, lat: f.lat, lon: f.lon, acc: Math.round(f.acc), kmh: kmh === null ? null : Math.round(kmh * 10) / 10 });
      if (kmh !== null) {
        this.km += d / 1000;
        if (kmh > this.limit) { this.kmOver += d / 1000; this.overSince ??= f.t; } else this.overSince = null;
        if (kmh > this.maxKmh) this.maxKmh = kmh;
        this.lastKmh = kmh;
      }
      this.lastT = f.t;
      return true;
    }
    summary() {
      return {
        lastKmh: this.lastKmh, overNow: this.lastKmh !== null && this.lastKmh > this.limit,
        overForS: this.overSince === null || this.lastT === null ? 0 : (this.lastT - this.overSince) / 1000,
        goodFixes: this.fixes.length, badFixes: this.bad, km: this.km, kmOver: this.kmOver, maxKmh: this.maxKmh,
      };
    }
    report() {
      return {
        bus: this.bus, limit: this.limit, from: this.fixes[0]?.t ?? null, to: this.lastT,
        km: this.km, kmOver: this.kmOver, maxKmh: this.maxKmh, goodFixes: this.fixes.length, badFixes: this.bad,
        trace: this.fixes,
      };
    }
  }
  root.Ride = Ride; root.metres = metres;
  if (typeof module !== 'undefined') module.exports = { Ride, metres };
})(typeof window !== 'undefined' ? window : globalThis);
