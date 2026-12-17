// OXG contact model.
// Illustrative: drives the globe on the first pages.
// Units: km, seconds, radians internally. Frames: ECI and ECEF, z towards north.

const MU = 398600.4418;
const J2 = 0.00108263;
const EARTH_SPIN = 7.292115146706979e-5; // rad/s
const SSO_RATE = (360 / 365.2422 / 86400) * (Math.PI / 180); // rad/s
const D2R = Math.PI / 180;

export const RE = 6378.137;
export const DAY = 86400;
const EPOCH_S = Date.parse('2026-09-21T00:00:00Z') / 1000;

const LINKS = {
  groundMaskDeg: 5,
  groundRange: 3000,
  customerToRelay: 2000,
  samePlane: 5000,
  crossPlane: 2000,
  grazeMargin: 100,
  maxHops: 20,
};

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
  ring1: { id: 'ring1', alt: 800, sso: true, ltan: 10.5, count: 14, phase: 25.7142857 },
  ring2: { id: 'ring2', alt: 800, sso: true, ltan: 6, count: 14, phase: 0 },
};

export const STAGES = [
  { id: 'india', stations: STATIONS.filter((s) => s.india), rings: [] },
  { id: 'stations', stations: STATIONS, rings: [] },
  { id: 'ring1', stations: STATIONS, rings: [RINGS.ring1] },
  { id: 'ring2', stations: STATIONS, rings: [RINGS.ring1, RINGS.ring2] },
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

const SIN_MASK = Math.sin(LINKS.groundMaskDeg * D2R);
function seesStation(ecef, s) {
  const x = ecef[0] - s.pos[0], y = ecef[1] - s.pos[1], z = ecef[2] - s.pos[2];
  const d = Math.sqrt(x * x + y * y + z * z);
  return d <= LINKS.groundRange && (x * s.up[0] + y * s.up[1] + z * s.up[2]) / d >= SIN_MASK;
}

const GRAZE2 = (RE + LINKS.grazeMargin) ** 2;
function linked(a, b, range) {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
  const d2 = x * x + y * y + z * z;
  if (d2 > range * range || d2 === 0) return false;
  const k = Math.max(0, Math.min(1, -(a[0] * x + a[1] * y + a[2] * z) / d2));
  const px = a[0] + k * x, py = a[1] + k * y, pz = a[2] + k * z;
  return px * px + py * py + pz * pz >= GRAZE2;
}

// The network at one instant. `path` runs customer -> relays -> station, or is null.
// `keep` is an earlier result for this stage: its route is held for as long as it still works.
export function networkAt(mission, stage, t, keep = null) {
  const theta = gmst(t);
  const cust = position(mission, 0, t);
  const custE = toEcef(cust, theta);
  const relays = [];
  for (const ring of stage.rings) {
    for (let i = 0; i < ring.count; i++) {
      const eci = position(ring, i, t);
      relays.push({ ring: ring.id, index: i, eci, ecef: toEcef(eci, theta) });
    }
  }
  const direct = stage.stations.find((s) => seesStation(custE, s));
  const net = { theta, customer: custE, relays, station: null, path: null };
  if (keep?.path?.length) {
    const p = keep.path, range = (i, j) => (relays[i].ring === relays[j].ring ? LINKS.samePlane : LINKS.crossPlane);
    if (linked(cust, relays[p[0]].eci, LINKS.customerToRelay) && seesStation(relays[p[p.length - 1]].ecef, keep.station)
      && p.every((j, n) => !n || linked(relays[p[n - 1]].eci, relays[j].eci, range(p[n - 1], j)))) {
      net.station = keep.station;
      net.path = p;
      return net;
    }
  }
  if (direct) {
    net.station = direct;
    net.path = [];
    return net;
  }
  // Breadth-first search outwards from the customer: fewest hops wins.
  const from = new Array(relays.length).fill(undefined);
  let frontier = [];
  relays.forEach((r, i) => {
    if (linked(cust, r.eci, LINKS.customerToRelay)) { from[i] = -1; frontier.push(i); }
  });
  for (let hop = 1; frontier.length && hop < LINKS.maxHops; hop++) {
    for (const i of frontier) {
      const s = stage.stations.find((st) => seesStation(relays[i].ecef, st));
      if (!s) continue;
      const path = [];
      for (let j = i; j !== -1; j = from[j]) path.unshift(j);
      net.station = s;
      net.path = path;
      return net;
    }
    const next = [];
    for (const i of frontier) {
      for (let j = 0; j < relays.length; j++) {
        if (from[j] !== undefined) continue;
        const range = relays[i].ring === relays[j].ring ? LINKS.samePlane : LINKS.crossPlane;
        if (linked(relays[i].eci, relays[j].eci, range)) { from[j] = i; next.push(j); }
      }
    }
    frontier = next;
  }
  return net;
}
