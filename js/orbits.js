// Positions for the globe on the first pages. The OXG rings are drawn for illustration:
// their height, timing and planes are not design values. Routes come ready-made from routes.js.
// Units: km, seconds, radians internally. Frames: ECI and ECEF, z towards north.

import { routes } from './routes.js';

const MU = 398600.4418;
const J2 = 0.00108263;
const EARTH_SPIN = 7.292115146706979e-5; // rad/s
const SSO_RATE = (360 / 365.2422 / 86400) * (Math.PI / 180); // rad/s
const D2R = Math.PI / 180;

export const RE = 6378.137;
export const DAY = 86400;
const EPOCH_S = Date.parse('2026-09-21T00:00:00Z') / 1000;

export const STATIONS = [
  { id: 'bengaluru', name: 'Bengaluru', lat: 13.03, lon: 77.52, india: true },
  { id: 'delhi', name: 'Delhi', lat: 28.61, lon: 77.21, india: true },
  { id: 'port_blair', name: 'Port Blair', lat: 11.62, lon: 92.73, india: true },
  { id: 'brunei', name: 'Brunei', lat: 4.9, lon: 114.94 },
  { id: 'biak', name: 'Biak', lat: -1.19, lon: 136.08 },
  { id: 'mauritius', name: 'Mauritius', lat: -20.35, lon: 57.55 },
  { id: 'bharati', name: 'Bharati', lat: -69.41, lon: 76.19 },
];

const RINGS = {
  ring1: { id: 'ring1', alt: 900, sso: true, ltan: 10.8, count: 14 },
  ring2: { id: 'ring2', alt: 900, sso: true, ltan: 6.3, count: 14 },
  ring3: { id: 'ring3', alt: 900, inc: 50, raan: 10, count: 14 },
  ring4: { id: 'ring4', alt: 900, inc: 50, raan: 190, count: 14 },
};

export const STAGES = [
  { id: 'india', stations: STATIONS.filter((s) => s.india), rings: [] },
  { id: 'stations', stations: STATIONS, rings: [] },
  { id: 'ring1', stations: STATIONS, rings: [RINGS.ring1] },
  { id: 'four', stations: STATIONS, rings: Object.values(RINGS) },
];

export const MISSION = { id: 'optical', alt: 500, sso: true, ltan: 10, count: 1 };

function ssoInclination(alt) {
  const a = RE + alt;
  const n = Math.sqrt(MU / (a * a * a));
  return Math.acos(-SSO_RATE / (1.5 * J2 * (RE / a) ** 2 * n));
}

export function gmst(t) {
  const d = EPOCH_S / 86400 + 2440587.5 - 2451545;
  let g = (280.46061837 + 360.98564736629 * d) % 360;
  if (g < 0) g += 360;
  return (g * D2R + EARTH_SPIN * t) % (2 * Math.PI);
}

// Unit vector towards the Sun, ECI.
export function sunDirection(t) {
  const d = (EPOCH_S + t) / 86400 + 2440587.5 - 2451545;
  const g = ((357.528 + 0.9856003 * d) % 360) * D2R;
  const l = (((280.46 + 0.9856474 * d) % 360) + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const e = (23.439 - 4e-7 * d) * D2R;
  return [Math.cos(l), Math.sin(l) * Math.cos(e), Math.sin(l) * Math.sin(e)];
}

const SUN0 = sunDirection(0);
const SUN_RA0 = Math.atan2(SUN0[1], SUN0[0]);

// Orbit elements and J2 rates, computed once per orbit definition.
const cache = new WeakMap();
function elements(o) {
  let e = cache.get(o);
  if (e) return e;
  const r = RE + o.alt;
  const inc = o.sso ? ssoInclination(o.alt) : o.inc * D2R;
  const n0 = Math.sqrt(MU / (r * r * r));
  const k = 1.5 * J2 * (RE / r) ** 2;
  const s2 = Math.sin(inc) ** 2;
  const n = n0 * (1 + k * (1 - 1.5 * s2));
  e = {
    r,
    ci: Math.cos(inc),
    si: Math.sin(inc),
    raan0: o.ltan === undefined ? (o.raan || 0) * D2R : SUN_RA0 + (o.ltan - 12) * (Math.PI / 12),
    raanRate: -k * n * Math.cos(inc),
    argRate: n + k * n * (2 - 2.5 * s2),
    phase: (o.phase || 0) * D2R,
    spacing: (2 * Math.PI) / o.count,
  };
  cache.set(o, e);
  return e;
}

// Position in ECI. `lead` shifts along the orbit, for drawing arcs.
export function position(orbit, index, t, lead = 0) {
  const e = elements(orbit);
  const u = e.phase + index * e.spacing + e.argRate * t + lead;
  const O = e.raan0 + e.raanRate * t;
  const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(O), sO = Math.sin(O);
  return [
    e.r * (cu * cO - su * sO * e.ci),
    e.r * (cu * sO + su * cO * e.ci),
    e.r * su * e.si,
  ];
}

// Unit normal of the orbit plane, ECI.
export function orbitNormal(orbit, t = 0) {
  const e = elements(orbit);
  const O = e.raan0 + e.raanRate * t;
  return [Math.sin(O) * e.si, -Math.cos(O) * e.si, e.ci];
}

export function toEcef(p, theta) {
  const c = Math.cos(theta), s = Math.sin(theta);
  return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]];
}

export function surface(lat, lon, r = RE) {
  const a = lat * D2R, b = lon * D2R;
  return [r * Math.cos(a) * Math.cos(b), r * Math.cos(a) * Math.sin(b), r * Math.sin(a)];
}

for (const s of STATIONS) {
  s.pos = surface(s.lat, s.lon);
  s.up = surface(s.lat, s.lon, 1);
}

// The network at one instant. `path` runs customer -> relays -> station, or is null.
export function networkAt(mission, row, t) {
  const theta = gmst(t), stage = STAGES[row], list = routes[row];
  const relays = [];
  for (const ring of stage.rings) {
    for (let i = 0; i < ring.count; i++) relays.push({ ring: ring.id, index: i, ecef: toEcef(position(ring, i, t), theta) });
  }
  let lo = 0, hi = list.length - 1; // the last route that has started by now
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (list[mid][0] <= t) lo = mid; else hi = mid - 1; }
  const [, station, ...path] = list[lo];
  const on = station !== undefined;
  return { theta, customer: toEcef(position(mission, 0, t), theta), relays, station: on ? STATIONS[station] : null, path: on ? path : null };
}
