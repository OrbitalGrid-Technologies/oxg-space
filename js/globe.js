// The globe: Earth is ray-cast in one WebGL fragment shader, and everything
// in orbit is drawn on a 2D canvas above it with the same camera.
import { RE, STATIONS, position, toEcef } from './orbits.js';

const DIST = 5; // camera distance in Earth radii
const RED = '#ff1744'; // only ever the customer's spacecraft and its signal
const D2R = Math.PI / 180;

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uCentre; uniform float uFocal; uniform float uReady;
uniform vec3 uCam, uRight, uUp, uFwd, uSun;
uniform sampler2D uDay, uNight;
out vec4 o;
const float PI = 3.14159265;
void main(){
  vec2 q = gl_FragCoord.xy - uCentre;
  vec3 ray = normalize(uFwd * uFocal + uRight * q.x + uUp * q.y);
  float b = dot(uCam, ray), c = dot(uCam, uCam);
  float d = sqrt(max(c - b * b, 0.));              // closest approach to Earth's centre
  float aa = fwidth(d);
  float disc = max(b * b - c + 1., 0.);
  vec3 n = normalize(uCam + ray * (-b - sqrt(disc)));
  float lit = dot(n, uSun);

  vec2 uv = vec2(atan(n.y, n.x) / (2. * PI) + .5, .5 - asin(clamp(n.z, -1., 1.)) / PI);
  float u2 = fract(uv.x + .5);                     // avoids the seam at 180 degrees
  vec2 dx = vec2(abs(dFdx(uv.x)) < abs(dFdx(u2)) ? dFdx(uv.x) : dFdx(u2), dFdx(uv.y));
  vec2 dy = vec2(abs(dFdy(uv.x)) < abs(dFdy(u2)) ? dFdy(uv.x) : dFdy(u2), dFdy(uv.y));
  vec3 day = textureGrad(uDay, uv, dx, dy).rgb;
  vec3 night = textureGrad(uNight, uv, dx, dy).rgb;

  float grey = dot(day, vec3(.3, .59, .11));
  day = mix(vec3(grey), day, .62) * vec3(.86, .96, 1.1);
  float sunlit = smoothstep(-.1, .22, lit);
  vec3 col = day * (.12 + .95 * max(lit, 0.)) * sunlit;
  col += night * night * vec3(1.5, 1.25, .95) * (1. - sunlit) + vec3(.012, .018, .03) * (1. - sunlit);

  float rim = pow(1. - clamp(dot(n, -ray), 0., 1.), 3.);
  vec3 air = vec3(.36, .58, .9);
  float airLit = smoothstep(-.35, .5, lit);
  col += air * rim * airLit * .75;
  col *= uReady;

  float inside = 1. - smoothstep(1. - aa, 1. + aa, d);
  float halo = exp(-max(d - 1., 0.) * 26.) * airLit * .42;
  vec3 space = vec3(.0196, .0275, .0431);
  o = vec4(mix(space + air * halo, col + space * .4, inside), 1.);
}`;

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const scale = (p) => [p[0] / RE, p[1] / RE, p[2] / RE];

export class Globe {
  constructor(glCanvas, overlay) {
    this.glCanvas = glCanvas;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d');
    this.ready = 0;
    this.lit = {}; // how bright each OXG satellite is now, eased as the route changes
    this.initGL();
  }

  initGL() {
    const gl = this.glCanvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) return; // the overlay then draws a plain disc instead
    const shader = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const k of ['uCentre', 'uFocal', 'uReady', 'uCam', 'uRight', 'uUp', 'uFwd', 'uSun', 'uDay', 'uNight']) this.u[k] = gl.getUniformLocation(prog, k);
    gl.uniform1i(this.u.uDay, 0); gl.uniform1i(this.u.uNight, 1);
    this.gl = gl;
    this.textures = [gl.createTexture(), gl.createTexture()];
    this.textures.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([10, 14, 22, 255]));
    });
  }

  async loadTextures(large) {
    if (!this.gl) return;
    await this.load(['day_2048', 'night_2048']);
    this.ready = 1;
    if (!large) return;
    await new Promise((go) => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 800)));
    await this.load(['day_4096']); // the night side barely shows, so it keeps the small image
  }

  async load(names) { // day first, then night
    const load = async (name) => {
      const img = new Image();
      img.src = `textures/earth_${name}.webp`;
      await img.decode();
      return img;
    };
    const images = await Promise.all(names.map(load));
    const gl = this.gl;
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    images.forEach((img, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    });
  }

  resize(w, h) {
    this.w = w; this.h = h;
    const dpr = window.devicePixelRatio || 1;
    this.glScale = Math.min(dpr, 1.75);
    this.scale2d = Math.min(dpr, 2);
    this.glCanvas.width = Math.round(w * this.glScale); this.glCanvas.height = Math.round(h * this.glScale);
    this.overlay.width = Math.round(w * this.scale2d); this.overlay.height = Math.round(h * this.scale2d);
  }

  // cam: { dir, up, radius, cx, cy }: unit vectors from Earth's centre, then CSS pixels.
  setCamera(cam) {
    this.cam = cam.dir.map((x) => x * DIST);
    this.fwd = cam.dir.map((x) => -x);
    this.right = unit(cross(this.fwd, cam.up));
    this.up = cross(this.right, this.fwd);
    this.focal = cam.radius * Math.sqrt(DIST * DIST - 1);
    this.view = cam;
  }

  project(p) {
    const v = [p[0] - this.cam[0], p[1] - this.cam[1], p[2] - this.cam[2]];
    const z = dot(v, this.fwd);
    return [this.view.cx + (this.focal * dot(v, this.right)) / z, this.view.cy - (this.focal * dot(v, this.up)) / z];
  }

  hidden(p) {
    const v = [p[0] - this.cam[0], p[1] - this.cam[1], p[2] - this.cam[2]];
    const len = Math.hypot(...v);
    const b = dot(this.cam, v) / len;
    const disc = b * b - DIST * DIST + 1;
    return disc > 0 && -b - Math.sqrt(disc) < len - 0.004;
  }

  // Pulls a ground point beyond the horizon back to the edge of the visible face.
  onFace(p) {
    const h = -dot(p, this.fwd), edge = 1 / DIST;
    if (h >= edge) return p;
    const side = unit(p.map((x, i) => x + h * this.fwd[i])), r = Math.sqrt(1 - edge * edge);
    return side.map((x, i) => x * r - edge * this.fwd[i]);
  }

  drawEarth(sun) {
    const gl = this.gl;
    if (!gl) {
      const { cx, cy, radius } = this.view, c = this.ctx;
      const g = c.createRadialGradient(cx - radius * 0.4, cy - radius * 0.4, 0, cx, cy, radius);
      g.addColorStop(0, '#24405f'); g.addColorStop(1, '#0a111c');
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, radius, 0, 7); c.fill();
      return;
    }
    const s = this.glScale, u = this.u;
    gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    gl.uniform2f(u.uCentre, this.view.cx * s, (this.h - this.view.cy) * s);
    gl.uniform1f(u.uFocal, this.focal * s);
    gl.uniform1f(u.uReady, this.fade ?? this.ready);
    gl.uniform3fv(u.uCam, this.cam); gl.uniform3fv(u.uRight, this.right);
    gl.uniform3fv(u.uUp, this.up); gl.uniform3fv(u.uFwd, this.fwd); gl.uniform3fv(u.uSun, sun);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Draws the visible parts of a 3D polyline. `style(i)` may vary it per segment.
  polyline(points, style) {
    const c = this.ctx;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (!a || !b || this.hidden(a) || this.hidden(b)) continue;
      style(i);
      const p = this.project(a), q = this.project(b);
      c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke();
    }
  }

  segment(a, b, n = 10) {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push([0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i) / n));
    return pts;
  }

  // `left` is the share of the current pass still to go, or null.
  draw({ net, sun, mission, t, show, dash, compact, left }) {
    const c = this.ctx;
    c.setTransform(this.scale2d, 0, 0, this.scale2d, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.drawEarth(sun);
    c.lineCap = 'round';
    const me = scale(net.customer);

    // Light means signal: the Earth goes dark except where a station can reach the satellite.
    const alphaOf = (s) => (s.india ? show.india : show.abroad);
    if (show.veil > 0.01 && this.gl) {
      c.fillStyle = `rgba(3,5,9,${0.66 * show.veil})`;
      c.fillRect(0, 0, this.w, this.h);
      c.globalCompositeOperation = 'destination-out';
      for (const s of STATIONS) {
        if (alphaOf(s) < 0.01) continue;
        c.fillStyle = `rgba(0,0,0,${0.19 * alphaOf(s)})`;
        for (let k = 1; k > 0.82; k -= 0.015) { // nested shapes give the light a soft edge
          const edge = footprint(s, k);
          if (edge.every((p) => dot(p, this.fwd) > -1 / DIST)) continue; // all beyond the horizon
          c.beginPath();
          for (let i = 0; i < edge.length; i += 4) { const q = this.project(this.onFace(edge[i])); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }
          c.fill();
        }
      }
      c.globalCompositeOperation = 'source-over';
    }

    // Ground stations, and one outline around everything they can reach together.
    c.font = `${compact ? 12 : 14}px "D-DIN", sans-serif`;
    c.textBaseline = 'middle';
    for (const s of STATIONS) {
      const alpha = alphaOf(s);
      if (alpha < 0.01) continue;
      const active = net.station === s;
      if (show.veil > 0.01) {
        const others = STATIONS.filter((o) => o !== s && alphaOf(o) > 0.5);
        c.lineWidth = net.station ? 1.6 : 1;
        c.strokeStyle = `rgba(255,255,255,${(net.station ? 0.85 : 0.3) * alpha * show.veil})`;
        this.polyline(footprint(s).map((p) => (others.some((o) => dot(p, o.up) > COS_REACH) ? null : p)), () => {});
      }
      const landing = active ? show.signal * (1 - show.names) : 0; // on the ring views, name where the signal lands
      const pos = scale(s.pos).map((x) => x * 1.001), far = this.hidden(pos);
      if (far && landing < 0.01) continue;
      const [x, y] = this.project(far ? this.onFace(pos) : pos); // beyond the horizon, it lands at the Earth's edge
      c.globalAlpha = alpha * (far ? landing : 1);
      c.fillStyle = 'rgba(5,7,11,.7)'; c.fillRect(x - 5, y - 5, 10, 10); // keeps it readable over ice
      c.fillStyle = '#fff'; c.fillRect(x - 3, y - 3, 6, 6);
      if (active && show.signal > 0.99) { c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.strokeRect(x - 7, y - 7, 14, 14); }
      const joined = s.india && show.abroad > 0.5; // one name for all three once the others join
      const label = landing > 0.01 ? landing : joined && s.name !== 'Bengaluru' ? 0 : show.names * (s.india ? Math.abs(2 * show.abroad - 1) : 1);
      if (label > 0.01) {
        c.globalAlpha = alpha * label;
        c.strokeStyle = 'rgba(5,7,11,.7)'; c.lineWidth = 4; c.lineJoin = 'round';
        // Keep the name clear of the signal, and inside the globe where a relayed one lands.
        const away = landing > 0.01 ? x > this.view.cx : active && this.project(me)[0] > x;
        c.textAlign = away ? 'right' : 'left';
        const name = joined && !landing ? 'India' : s.name, at = x + (away ? -12 : 12);
        c.strokeText(name, at, y + 0.5); c.fillText(name, at, y + 0.5);
        c.textAlign = 'left';
      }
      c.globalAlpha = 1;
    }

    // OXG satellites and the laser links between neighbours.
    // With four rings up, only those carrying the signal stay bright, so the route is easy to follow.
    const now = performance.now(), ease = 1 - Math.exp(-Math.min(100, now - (this.eased || now)) / 250);
    this.eased = now;
    const calm = show.ring2 * show.signal, busy = new Set((net.path || []).map((i) => net.relays[i].ring));
    const relays = net.relays.map((r, i) => {
      const goal = net.path?.includes(i) ? 1 : busy.has(r.ring) ? 0.45 : 0.06, key = r.ring + r.index;
      const lit = (this.lit[key] = (this.lit[key] ?? goal) + (goal - (this.lit[key] ?? goal)) * ease);
      const f = 1 + (lit - 1) * calm;
      return { ...r, f, p: scale(r.ecef), a: show.sat(r.ring, r.index) * f * (0.35 + 0.65 * show.me) };
    });
    for (const ring of ['ring1', 'ring2', 'ring3', 'ring4']) {
      const sats = relays.filter((r) => r.ring === ring);
      sats.forEach((r, i) => {
        const next = sats[(i + 1) % sats.length], a = Math.min(r.a, next.a);
        if (a < 0.01) return;
        c.lineWidth = 1.1; c.strokeStyle = `rgba(214,226,238,${0.5 * a})`;
        this.polyline(this.segment(r.p, next.p), () => {});
      });
    }
    c.fillStyle = '#fff';
    for (const r of relays) {
      if (r.a < 0.01 || this.hidden(r.p)) continue;
      const [x, y] = this.project(r.p);
      c.globalAlpha = r.a; c.beginPath(); c.arc(x, y, (compact ? 2.4 : 3.2) * (0.6 + 0.4 * r.f), 0, 7); c.fill(); c.globalAlpha = 1;
    }

    // The customer's orbit: a fading trail behind and a short lead ahead.
    const arc = [];
    for (let d = -70; d <= 0; d += 2) arc.push(scale(toEcef(position(mission, 0, t, d * D2R), net.theta)));
    c.strokeStyle = RED; c.lineWidth = 2;
    this.polyline(arc, (i) => { c.globalAlpha = (i / arc.length) ** 1.8 * 0.85 * show.me; });
    c.globalAlpha = 1;

    // The signal: satellite, any relays, then the ground station.
    if (net.path) {
      const hops = [me, ...net.path.map((i) => scale(net.relays[i].ecef)), this.onFace(scale(net.station.pos)).map((x) => x * 1.001)];
      c.strokeStyle = RED; c.lineWidth = compact ? 2 : 2.4;
      for (let i = 1; i < hops.length; i++) {
        const reach = Math.min(1, show.signal * (hops.length - 1) - (i - 1)); // the signal arrives hop by hop
        if (reach <= 0) break;
        const radio = i === 1 || i === hops.length - 1; // radio links dashed, laser links solid
        c.setLineDash(radio ? [5, 6] : []); c.lineDashOffset = -dash;
        const to = hops[i].map((x, k) => hops[i - 1][k] + (x - hops[i - 1][k]) * reach);
        const pts = this.segment(hops[i - 1], to, 14);
        for (const far of [false, true]) { // the part behind the Earth shows faintly
          const run = pts.filter((p) => this.hidden(p) === far).map((p) => this.project(p));
          if (run.length < 2) continue;
          c.globalAlpha = far ? 0.4 : 1;
          c.beginPath(); run.forEach((p, k) => (k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke();
        }
        c.globalAlpha = 1;
      }
      c.setLineDash([]);
    }
    const behind = this.hidden(me);
    if (show.me > 0.01 && (!behind || show.ring1 > 0.01)) { // on the ring views it shows faintly behind the Earth
      c.globalAlpha = show.me * (behind ? 0.45 : 1);
      const [x, y] = this.project(me);
      c.fillStyle = RED; c.beginPath(); c.arc(x, y, compact ? 4.5 : 6, 0, 7); c.fill();
      const ring = (compact ? 9 : 12) + (left === null ? 0 : 3);
      if (left !== null) { c.strokeStyle = 'rgba(5,7,11,.7)'; c.lineWidth = 8; c.beginPath(); c.arc(x, y, ring, 0, 7); c.stroke(); } // readable over ice
      c.strokeStyle = net.path && left === null ? '#fff' : 'rgba(255,23,68,.55)'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, ring, 0, 7); c.stroke();
      if (left !== null) { // the white ring runs down as the pass runs out
        c.strokeStyle = '#fff'; c.lineWidth = 3.5;
        c.beginPath(); c.arc(x, y, ring, -Math.PI / 2, -Math.PI / 2 + left * 2 * Math.PI); c.stroke();
      }
      c.globalAlpha = 1;
    }
  }
}

// Ground circle from which a station can reach a satellite at 500 km, above 5 degrees.
const REACH = Math.acos((RE / (RE + 500)) * Math.cos(5 * D2R)) - 5 * D2R;
const COS_REACH = Math.cos(REACH) + 1e-4;
const circles = new Map();
function footprint(s, k = 1) {
  const key = s.id + k;
  if (circles.has(key)) return circles.get(key);
  const n = s.up, e = unit(cross([0, 0, 1], n)), m = cross(n, e), pts = [];
  for (let i = 0; i <= 240; i++) {
    const a = (i / 240) * 2 * Math.PI, sr = Math.sin(REACH * k), cr = Math.cos(REACH * k);
    pts.push([0, 1, 2].map((j) => n[j] * cr + (e[j] * Math.cos(a) + m[j] * Math.sin(a)) * sr));
  }
  circles.set(key, pts);
  return pts;
}
