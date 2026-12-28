import { DAY, MISSION as mission, gmst, networkAt, position, sunDirection, toEcef } from './orbits.js';
import { results, windows } from './windows.js';
import { Globe, cross, dot, unit } from './globe.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 819px), (max-width: 1100px) and (orientation: portrait)'); // as in site.css
const R2D = 180 / Math.PI;

const story = $('.story');
const stageEl = $('.stage');
const globe = new Globe($('#earth'), $('#orbits'));

// ---------- story state ----------
const figures = results.map((m) => m.percent);
const waits = results.map((m) => (m.worstWait ? `Longest wait ${+(m.worstWait / 3600).toFixed(1)} h` : ''));
let current = -1;
// Start a few minutes before a morning pass over India, or during it if motion is off.
const inPass = (windows[0][1][0] + windows[0][1][1]) / 2, outOfReach = 5.42 * 3600, inGap = 20.67 * 3600; // inGap: one ring alone is out of contact
let t = still.matches ? inPass : 4.5 * 3600;
let playing = !still.matches;
let visible = true;
let compact = false;
let W = 0, H = 0, topBar = 0, heroFree = 0, clear = []; // clear: globe space above each statement on phones

// Where the camera sits for each beat. Beats 0 and 1 stay over India; beat 2 rides
// along with the satellite; ring beats hold still in space so the Earth turns beneath.
// Beat 3 looks straight at the ring's plane, so the ring and the satellite never hide;
// beat 4 turns a little, so the other rings cross in front.
function viewFor(beat) {
  const wide = {
    0: { lat: 21, lon: 79, r: 0.56 * H, cx: 0.7 * W, cy: 0.5 * H },
    1: { lat: 20, lon: 80, r: 0.86 * H, cx: 0.7 * W, cy: 0.5 * H },
    2: { ride: true, r: 0.5 * H, cx: 0.69 * W, cy: 0.52 * H },
    3: { lat: -2, sun: -117, r: 0.39 * H, cx: 0.69 * W, cy: 0.5 * H },
    4: { lat: 3, sun: -130, r: 0.39 * H, cx: 0.69 * W, cy: 0.5 * H },
  }[beat];
  // On phones the globe fits whatever space is left above the readout.
  const free = clear[Math.max(beat - 1, 0)], mid = topBar + free / 2, fit = Math.max(Math.min(0.43 * W, free * 0.47), 0.3 * W);
  const tall = {
    0: { lat: 21, lon: 79, r: Math.max(Math.min(0.56 * W, heroFree * 0.6), 0.36 * W), cx: 0.5 * W, cy: topBar + heroFree * 0.54 },
    1: { lat: 18, lon: 80, r: Math.max(0.74 * W, free * 0.9), cx: 0.5 * W, cy: mid },
    2: { ride: true, r: fit * 1.06, cx: 0.5 * W, cy: mid },
    3: { lat: -2, sun: -117, r: fit * 0.92, cx: 0.5 * W, cy: mid },
    4: { lat: 3, sun: -130, r: fit * 0.92, cx: 0.5 * W, cy: mid },
  }[beat];
  const v = compact ? tall : wide;
  if (!compact) v.r = Math.min(v.r, W * 0.5 * (v.r / H));
  return v;
}

const cam = {};
const show = { india: 0, abroad: 0, veil: 0, names: 0, ring1: 0, ring2: 0, me: 1, signal: 1, day: 0 };
// The last screen switches on three more rings together.
show.sat = (ring, i) => Math.max(0, Math.min(1, (ring === 'ring1' ? show.ring1 : show.ring2) * 15 - i));

const oneRing = (at) => windows[2].some(([a, b]) => at >= a && at < b); // is one ring alone in contact?

function targets(beat) {
  // Ring beats in order: the ring switches on, the signal runs along it, then the Earth lights up.
  // Beat 4 first moves to the gap one ring leaves, so the other rings are seen to close it.
  const signal = (beat === 3 && show.ring1 < 0.999) || (beat === 4 && show.ring2 < 0.999) ? 0 : 1;
  const dark = beat === 1 || beat === 2 || (beat === 4 && leaving ? !oneRing(t) : beat >= 3 && (show.signal < 0.999 || !inContact));
  return {
    india: beat >= 1 ? 1 : 0,
    abroad: beat >= 2 ? 1 : 0,
    veil: dark ? 1 : 0,
    day: beat >= 1 ? 1 : 0,
    signal,
    names: beat === 1 || beat === 2 ? 1 : 0,
    ring1: beat >= 3 ? 1 : 0,
    ring2: beat >= 4 && (show.ring2 > 0 || (!leaving && show.ring1 > 0.999 && show.veil > 0.999)) ? 1 : 0,
    me: rushing ? 0 : 1,
  };
}

// While light stands for signal, hold the sun over the view so night never hides it.
// The ring views keep a little night at the edge, for shape.
function sunFor(theta) {
  const real = toEcef(sunDirection(t), theta);
  if (show.day < 0.001) return real;
  const up = 0.22 + 0.08 * show.ring1, left = 0.4 + 0.35 * show.ring1;
  const right = cross(cam.up, cam.dir), held = unit(cam.dir.map((x, i) => x + up * cam.up[i] - left * right[i]));
  return unit(real.map((x, i) => x + (held[i] - x) * show.day));
}

// The direction the camera looks from, and which way is up on screen.
function poseFor(v) {
  if (v.ride) { // look a little ahead of the satellite, with its direction of travel up
    const at = (deg) => unit(toEcef(position(mission, 0, t, deg / R2D), gmst(t)));
    const dir = at(17), ahead = at(40);
    return { dir, up: unit(ahead.map((x, i) => x - dir[i] * dot(ahead, dir))) };
  }
  let lon = v.lon / R2D;
  const lat = v.lat / R2D;
  if (v.sun !== undefined) {
    const s = toEcef(sunDirection(t), gmst(t));
    lon = Math.atan2(s[1], s[0]) + v.sun / R2D;
  }
  return {
    dir: [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)],
    up: [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)],
  };
}

// Turns the camera a share `k` of the way to a pose, by the shortest rotation.
function turn(goal, k) {
  const a = [cam.dir, cam.up, cross(cam.dir, cam.up)], b = [goal.dir, goal.up, cross(goal.dir, goal.up)];
  const trace = a.reduce((s, x, i) => s + dot(x, b[i]), 0);
  const angle = Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)));
  if (angle < 1e-5) return;
  const sum = [0, 1, 2].map((i) => a.reduce((s, x, j) => s + cross(x, b[j])[i], 0));
  const axis = Math.hypot(...sum) > 1e-4 ? unit(sum) : cam.dir;
  const c = Math.cos(angle * k), s = Math.sin(angle * k);
  const rotate = (v) => { const w = cross(axis, v), d = dot(axis, v) * (1 - c); return v.map((x, i) => x * c + w[i] * s + axis[i] * d); };
  const dir = unit(rotate(cam.dir)), up = rotate(cam.up);
  cam.up = unit(up.map((x, i) => x - dir[i] * dot(up, dir)));
  cam.dir = dir;
}

function moveCamera(dt) {
  const v = viewFor(Math.max(current, 0));
  const pose = poseFor(v), theta = gmst(t);
  if (v.sun !== undefined && cam.radius !== undefined) { // ring views hold still in space while the Earth turns
    cam.dir = toEcef(cam.dir, theta - cam.theta); cam.up = toEcef(cam.up, theta - cam.theta);
  }
  cam.theta = theta;
  const k = cam.radius === undefined || still.matches ? 1 : 1 - Math.exp(-dt * 3.4);
  if (cam.radius === undefined) Object.assign(cam, { ...pose, radius: v.r, cx: v.cx, cy: v.cy });
  turn(pose, k);
  cam.radius += (v.r - cam.radius) * k;
  cam.cx += (v.cx - cam.cx) * k;
  cam.cy += (v.cy - cam.cy) * k;
  const goal = targets(Math.max(current, 0));
  for (const key in goal) {
    const seconds = key.startsWith('ring') ? 1.6 : key === 'signal' && goal[key] ? 0.9 : 0.5;
    const step = still.matches ? 1 : dt / seconds;
    show[key] += Math.max(-step, Math.min(step, goal[key] - show[key]));
  }
}

// ---------- readout ----------
const numberEl = $('#number');
let shown = figures[0], countFrom = figures[0], countStart = 0, settled = false;
const pct = (x) => (x > 99.95 ? '100' : x.toFixed(1));

function setBeat(beat) {
  if (beat === current) return;
  current = beat;
  leaving = beat >= 2;
  stageEl.dataset.beat = beat;
  $$('.beat').forEach((el, i) => el.classList.toggle('on', i === beat));
  const row = Math.max(beat - 1, 0);
  settled = false;
  if (!playing && beat > 0) { // paused: show a moment that matches the words
    t = [0, inPass, outOfReach, outOfReach, inGap][beat];
    leaving = false;
  }
}

// The number moves when the light does: on ring beats it waits for the signal to land.
const landed = () => current < 3 || (!(current === 4 && leaving) && show[current === 3 ? 'ring1' : 'ring2'] > 0.999 && show.signal > 0.999);
function countUp(now) {
  const row = Math.max(current - 1, 0), goal = figures[row];
  if (!settled) {
    if (!landed()) return;
    settled = true; countFrom = shown; countStart = now;
    $('#wait').textContent = waits[row];
  }
  if (shown === goal) return;
  const p = still.matches ? 1 : Math.max(0, Math.min(1, (now - countStart) / 1100));
  shown = p === 1 ? goal : countFrom + (goal - countFrom) * (1 - (1 - p) ** 3);
  numberEl.textContent = pct(shown);
}

const duration = (s) => {
  const m = Math.round(s / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${Math.max(m, 1)} min`;
};
const statusEl = $('#status'), statusText = $('#status-text');
const clock = $('#clock');
let lastText = '';

function updateStatus(net, list) {
  let text;
  if (current === 4 && !landed()) { // still on one ring: say how long its gap would last
    const next = windows[2].find(([a, b]) => a > t && b - a > 60);
    text = oneRing(t) ? 'In contact' : `Out of contact. Next pass in ${duration((next ? next[0] : DAY) - t)}`;
  } else if (net.path && !landed()) text = 'Out of contact';
  else if (net.path) {
    const n = net.path.length;
    text = n ? `In contact through ${n} OXG satellite${n > 1 ? 's' : ''}` : `In contact with ${net.station.name}`;
  } else {
    const next = list.find(([a]) => a > t) || [list[0][0] + DAY];
    text = `Out of contact. Next pass in ${duration(next[0] - t)}`;
  }
  if (text !== lastText) {
    statusText.textContent = lastText = text;
    statusEl.classList.toggle('live', text.startsWith('In'));
  }
  const m = Math.floor(t / 60);
  clock.textContent = `, ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} UTC`;
}

// ---------- loop ----------
const SPEED = 360; // simulated seconds per second: 1 s on screen is 6 min in orbit
let last = 0, dash = 0, rushing = false, leaving = false, rush = 0, inContact = false, kept = null;
const RING1_GAP = windows[2].find(([a, b]) => b - a > 3600)[1]; // the first ring's one long gap starts here

// On the first scroll each pass plays slowly, then the long wait rushes by.
function pace() {
  rushing = false;
  if (current === 2 && leaving) { // arrive on "can't call home" already out of contact
    leaving = windows[1].some(([a, b]) => t >= a - 60 && t < b);
    return leaving ? 4 * SPEED : SPEED;
  }
  if (current === 3 && t > RING1_GAP) { rushing = true; return (DAY - RING1_GAP) / 2.4; }
  if (current === 3 && leaving) { // while the ring switches on, move to where it carries the signal
    leaving = show.ring1 < 0.999 && !(kept?.path?.length > 2);
    if (leaving) return 4 * SPEED;
  }
  if (current === 4 && leaving) {
    const ahead = (inGap - t + DAY) % DAY; // seconds until the gap; a wrap past it means we have arrived
    if (ahead > DAY - 7200 || ahead < 60) leaving = false;
    else { rushing = true; rush ||= ahead / 1.3; return Math.min(rush, ahead * 12); }
  }
  rush = 0;
  if (current >= 3) return 150; // slow enough to follow each hop
  if (current !== 1) return SPEED;
  const list = windows[0], before = 100, after = 90;
  const i = list.findIndex(([, end]) => t < end + after);
  const next = i < 0 ? list[0][0] + DAY : list[i][0];
  if (t >= next - before) return 90;
  const from = (i > 0 ? list[i - 1][1] : i < 0 ? list[list.length - 1][1] : list[list.length - 1][1] - DAY) + after;
  const length = next - before - from;
  rushing = true;
  return (length / 2.4) * Math.max(0.1, 1.5 * Math.sin((Math.PI * (t - from)) / length));
}

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
  last = now;
  render(dt, now);
  if (visible && !document.hidden) requestAnimationFrame(frame); else last = 0;
}

function render(dt, now) {
  if (playing) { t = (t + dt * pace()) % DAY; dash += dt * 26; }
  const row = Math.max(current - 1, 0);
  const net = networkAt(mission, row, t);
  kept = row >= 2 ? net : null;
  inContact = !!net.path;
  if (current >= 0) countUp(now);
  moveCamera(dt);
  // Rings still folding away keep drawing for a moment after their beat ends.
  const drawn = show.ring2 > 0 && row < 3 ? { ...networkAt(mission, 3, t), path: net.path, station: net.station } : show.ring1 > 0 && row < 2 ? { ...networkAt(mission, 2, t), path: net.path, station: net.station } : net;
  if (current === 0 || (current === 4 && show.ring2 < 0.999)) Object.assign(drawn, { path: null, station: null }); // no signal on the first screen, or before the other rings are up
  globe.fade = still.matches ? globe.ready : Math.min(globe.ready, (globe.fade || 0) + dt * 1.2);
  const pass = (current === 1 || current === 2) && windows[row].find(([a, b]) => t >= a && t < b);
  const left = pass ? (pass[1] - t) / (pass[1] - pass[0]) : null;
  globe.setCamera(cam);
  globe.draw({ net: drawn, sun: sunFor(net.theta), mission, t, show, dash, compact, left });
  if (current > 0) updateStatus(net, windows[row]);
}

const refresh = () => { if (!visible || document.hidden) return; last = performance.now(); requestAnimationFrame(frame); };

const header = $('.top');

function onScroll() {
  setBeat(Math.max(0, Math.min(4, Math.round(-story.getBoundingClientRect().top / H))));
}

function measure() {
  W = stageEl.clientWidth; H = stageEl.clientHeight;
  compact = narrow.matches;
  globe.resize(W, H);
  const base = stageEl.getBoundingClientRect().top;
  topBar = header.offsetHeight;
  clear = $$('.say').map((el) => $('.panel').offsetTop + el.offsetTop - topBar);
  heroFree = $('.hero').getBoundingClientRect().top - base - topBar;
  cam.radius = undefined;
  onScroll();
}

// Scrolling is free, and no swipe is ever blocked. Once it stops between two pages, it carries on to the
// page you were heading for, so it never rests halfway. The globe's story and tall pages scroll freely.
const pages = ['#network', '#synapse', '#company', '#contact', '#careers'].map((s) => $(s));
const MOVED = 0.08, REST = 140; // how much of a screen counts as meaning to move on; milliseconds without movement
let peak = scrollY, way = 1, byHand = false, touching = false, rest = 0;
function settle() {
  if (!byHand || touching || still.matches) return;
  const y = scrollY, screen = innerHeight, stops = [pages[0].offsetTop * 0.8]; // the story's last screen
  for (const p of pages) {
    const top = p.offsetTop, low = top + p.offsetHeight - screen; // low: where a tall page shows its last line
    stops.push(top);
    if (low > top + 4) { if (y > top && y < low) return; stops.push(low); }
  }
  stops.push(document.documentElement.scrollHeight - screen);
  const n = stops.findIndex((s) => s > y + 1);
  if (n < 1) return; // still in the story, or at the very end
  const from = stops[n - 1], to = stops[n], enough = Math.min(MOVED * screen, (to - from) / 4);
  const target = way > 0 ? (y - from > enough ? to : from) : (to - y > enough ? from : to);
  byHand = false;
  if (Math.abs(target - y) > 1) scrollTo({ top: target });
}
const waitToSettle = () => { clearTimeout(rest); rest = setTimeout(settle, REST); };
addEventListener('scroll', () => {
  const moved = scrollY - peak; // peak: the furthest point in the current direction
  if (moved * way > 0) peak = scrollY;
  else if (Math.abs(moved) > 5) { way = -way; peak = scrollY; } // a real change of direction, not a tremble
  waitToSettle();
}, { passive: true });
// Any touch of the wheel, screen or keys can interrupt a settling page, so each one starts the wait again.
for (const type of ['wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'keydown']) {
  addEventListener(type, (e) => { byHand = true; if (e.touches) touching = e.touches.length > 0; waitToSettle(); }, { passive: true });
}
addEventListener('mousedown', () => { byHand = false; }); // dragging the scroll bar, or a click on a link

new ResizeObserver(measure).observe(stageEl);
addEventListener('scroll', onScroll, { passive: true });
document.addEventListener('visibilitychange', refresh);
new IntersectionObserver(([e]) => {
  const was = visible;
  visible = e.isIntersecting;
  if (visible && !was) refresh();
}).observe(stageEl);

const toggle = $('#toggle');
function paintToggle() {
  toggle.textContent = playing ? 'Pause' : 'Play';
  toggle.setAttribute('aria-label', playing ? 'Pause the orbit animation' : 'Play the orbit animation');
}
toggle.addEventListener('click', () => { playing = !playing; paintToggle(); });
paintToggle();

measure();
globe.loadTextures(W * devicePixelRatio > 1400 && !navigator.connection?.saveData).catch(() => { globe.ready = 1; });
requestAnimationFrame(frame);

// ---------- menu ----------
const menu = $('#menu'), nav = $('#nav');
const setMenu = (open) => { menu.setAttribute('aria-expanded', open); nav.classList.toggle('open', open); };
menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
nav.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
