// Team bios and job openings. Kept apart from the globe so they work even if the globe cannot start.
const $ = (s, el = document) => el.querySelector(s);

// Founder cards: click to flip to the bio, click again to flip back.
document.querySelectorAll('.card').forEach((card) => {
  const front = card.querySelector('.front'), back = card.querySelector('.back');
  const set = (flipped) => {
    card.classList.toggle('flipped', flipped);
    front.setAttribute('aria-expanded', flipped);
    front.inert = flipped; back.inert = !flipped; // only the side you can see takes focus and clicks
  };
  set(false);
  front.addEventListener('click', () => { set(true); back.querySelector('.shut').focus({ preventScroll: true }); });
  back.addEventListener('click', (e) => { if (!e.target.closest('a')) { set(false); front.focus({ preventScroll: true }); } });
});

// Motion: each page plays once as it arrives, and its loops pause while it is off screen (see "Motion" in site.css).
if ('IntersectionObserver' in window) {
  const line = $('.hello-line'), text = line.textContent;
  line.innerHTML = '<span class="sr"></span><span class="typed" aria-hidden="true"></span>';
  line.firstChild.textContent = text;
  [...text].forEach((c, i) => { const s = document.createElement('span'); s.textContent = c; s.style.setProperty('--i', i); line.lastChild.append(s); });
  const pages = document.querySelectorAll('#network, #synapse, #company, #contact, #careers');
  const watch = new IntersectionObserver((list) => list.forEach(({ target, isIntersecting, intersectionRatio: seen }) => {
    if (seen >= 0.35) target.classList.add('on'); else if (!isIntersecting) target.classList.remove('on');
  }), { threshold: [0, 0.35] });
  pages.forEach((p) => watch.observe(p));
  document.documentElement.classList.add('moves');
}

// How your data gets home: point at a step to follow the signal that far. What counts as pointing never moves
// with the drawing, so nothing flickers. (The way it answers follows the open-source Hairline figures.)
const route = $('#network'), drawing = $('.scene', route);
if (drawing && matchMedia('(any-hover: hover)').matches) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), EDGES = [256, 512, 775, 1085]; // where one step ends and the next starts, in the drawing's units
  const items = [...route.querySelectorAll('.route li')], parts = [...drawing.querySelectorAll('.part')], lift = [0, 0, 0, 0, 0, 0], speed = [0, 0, 0, 0, 0, 0];
  const top = [0, 0, 0, 0, 0, 0]; parts.forEach((p) => { top[p.dataset.step] = +p.dataset.lift; });
  const links = [...drawing.querySelectorAll('.link')].map((g) => ({ g, ends: g.dataset.ends.split(' ').map(Number), paths: [...g.children], at: g.firstChild.getAttribute('d').match(/[\d.]+/g).map(Number) }));
  let at = 0, moving = false, then = 0;
  const place = () => {
    parts.forEach((p) => p.setAttribute('transform', `translate(0 ${-lift[p.dataset.step].toFixed(2)})`));
    links.forEach(({ ends: [a, b], paths, at: [x1, y1, x2, y2] }) => paths.forEach((p) => p.setAttribute('d', `M${x1} ${(y1 - lift[a]).toFixed(2)}L${x2} ${(y2 - lift[b]).toFixed(2)}`)));
  };
  const step = (now) => {
    const dt = Math.min(0.032, (now - then) / 1000); then = now; moving = false;
    for (let i = 1; i < 6; i++) {
      const goal = i === at ? top[i] : 0;
      speed[i] += (100 * (goal - lift[i]) - 18 * speed[i]) * dt; lift[i] += speed[i] * dt;
      if (calm.matches || Math.abs(goal - lift[i]) + Math.abs(speed[i]) < 0.05) { lift[i] = goal; speed[i] = 0; } else moving = true;
    }
    place();
    if (moving) requestAnimationFrame(step);
  };
  const point = (n) => {
    if (n === at) return;
    at = n;
    if (n) route.dataset.at = n; else delete route.dataset.at;
    parts.forEach((p) => p.classList.toggle('at', +p.dataset.step === n));
    items.forEach((li, i) => li.classList.toggle('at', i + 1 === n));
    links.forEach(({ g }) => g.classList.toggle('lit', +g.dataset.step <= n));
    if (!moving) { moving = true; then = performance.now(); requestAnimationFrame(step); }
  };
  drawing.addEventListener('pointermove', (e) => {
    const box = drawing.getBoundingClientRect(), x = (e.clientX - box.left) / box.width * 1280;
    point(1 + EDGES.filter((edge) => x >= edge).length);
  });
  items.forEach((li, i) => li.addEventListener('pointerenter', () => point(i + 1)));
  for (const el of [drawing, $('.route', route)]) el.addEventListener('pointerleave', () => point(0));
}

// Join the mission: two beams, each following a satellite we never see. Without motion the drawing stands still.
const beams = [...document.querySelectorAll('.steer')];
if (beams.length && 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const page = $('#careers'), PASS = 11, WAIT = 2.6; // seconds: one pass; time for the solar array to unfold first
  const LONG = 620, WAVE = 34, SPREAD = 0.045, SPEED = 1.1; // as steered() in tools/build_route.py; waves a second
  const parts = beams.map((el, n) => {
    const [o, a, b] = el.dataset.face.split(' ').map((p) => p.split(',').map(Number)); // a corner and two edges of the array
    const c = [0, 1].map((k) => o[k] + (a[k] + b[k]) / 2), cells = [];
    for (let i = 0; i < 10; i++) for (let j = 0; j < 8; j++) {
      const on = (f, g) => [0, 1].map((k) => o[k] + (i + f) / 10 * a[k] + (j + g) / 8 * b[k]), [x, y] = on(0.5, 0.5);
      cells.push({ x: x - c[0], y: y - c[1], d: 'M' + [[0.12, 0.12], [0.88, 0.12], [0.88, 0.88], [0.12, 0.88]].map(([f, g]) => on(f, g).map((v) => v.toFixed(1))).join('L') + 'Z' });
    }
    const corners = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]) => [0, 1].map((k) => o[k] - c[k] + i * a[k] + j * b[k]));
    return { el, c, cells, corners, tiles: el.querySelectorAll('.tiles'), lobes: el.querySelectorAll('.lobe path'), waves: $('.waves', el), fade: $(`#beam${n}`) };
  });
  let clock = -WAIT, last = 0, running = false;
  const draw = () => parts.forEach(({ el, c, cells, corners, tiles, lobes, waves, fade }, n) => {
    const t = ((Math.max(0, clock) / PASS) + 0.12 + n * 0.45) % 1; // the second satellite is about half a pass ahead
    const dx = (n ? 100 : -640) + 540 * t - c[0], dy = 900 - c[1], far = Math.hypot(dx, dy), ux = dx / far, uy = dy / far; // one keeps left, the other right
    const at = (d, w) => `${(c[0] + d * ux - w * uy).toFixed(1)} ${(c[1] + d * uy + w * ux).toFixed(1)}`; // d along the beam, w across it
    const side = corners.map(([x, y]) => [y * ux - x * uy, x * ux + y * uy]).sort((p, q) => p[0] - q[0]), [lo, from] = side[0], [hi, till] = side[3];
    const m = (lo + hi) / 2, h = (hi - lo) / 2, wide = LONG * SPREAD;
    lobes[0].setAttribute('d', `M${at(from, lo)}L${at(LONG, lo - wide)}L${at(LONG, hi + wide)}L${at(till, hi)}Z`);
    lobes[1].setAttribute('d', `M${at(0, m - h * 0.45)}L${at(LONG, m - h * 0.45 - wide * 0.3)}L${at(LONG, m + h * 0.45 + wide * 0.3)}L${at(0, m + h * 0.45)}Z`);
    const phase = (Math.max(0, clock) * SPEED) % 1, edge = Math.max(...side.map((p) => p[1]));
    let arcs = '';
    for (let d = (Math.ceil(edge / WAVE - phase) + phase) * WAVE; d < LONG; d += WAVE) {
      const w = h + d * SPREAD;
      arcs += `M${at(d - w * 0.22, m - w)}Q${at(d + w * 0.22, m)} ${at(d - w * 0.22, m + w)}`;
    }
    waves.setAttribute('d', arcs);
    const lit = ['', '', '']; // the array's tiles, by brightness: the delay between them is what points the beam
    for (const { x, y, d } of cells) {
      const level = Math.floor((0.5 + 0.5 * Math.cos(2 * Math.PI * ((x * ux + y * uy) / WAVE - phase))) * 3.999) - 1;
      if (level >= 0) lit[level] += d;
    }
    tiles.forEach((path, i) => path.setAttribute('d', lit[i]));
    const [x1, y1] = at(0, 0).split(' '), [x2, y2] = at(LONG, 0).split(' ');
    for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) fade.setAttribute(k, v);
    el.style.opacity = clock < 0 ? 0 : Math.min(1, clock * 2, Math.min(t, 1 - t) * 12);
  });
  const tick = (now) => {
    if (!page.classList.contains('on')) { running = false; return; }
    clock += Math.min(0.1, (now - last) / 1000); last = now;
    draw();
    requestAnimationFrame(tick);
  };
  draw();
  new MutationObserver(() => {
    if (running || !page.classList.contains('on')) return;
    running = true; last = performance.now(); requestAnimationFrame(tick);
  }).observe(page, { attributes: true, attributeFilter: ['class'] });
}

// Careers: roles come from jobs.json. An empty list leaves the "no open positions" line showing.
// Each role: { id, title, department, location, type, description, jdUrl } (only title is required).
const button = $('#openings'), none = $('#no-openings'), drawer = $('#jobs'), list = $('#jobs-list');
const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };
const safe = (url) => /^(https?:\/\/|\/|[\w.-]+\/|[\w.-]+\.html)/i.test(url) && !/^\s*javascript:/i.test(url);

function show(jobs) {
  if (!Array.isArray(jobs) || !jobs.length) return;
  for (const job of jobs) {
    const card = el('article', 'job');
    card.append(el('h3', '', job.title));
    const tags = [job.department, job.location, job.type].filter(Boolean);
    if (tags.length) card.append(el('p', 'tags', tags.join(' · ')));
    if (job.description) card.append(el('p', '', job.description));
    const actions = el('p', 'job-actions');
    const apply = el('a', 'button', 'Apply');
    const mail = 'mailto:careers@oxg.space?subject=' + encodeURIComponent('Application: ' + job.title);
    apply.href = job.jdUrl && safe(job.jdUrl) ? job.jdUrl + '#apply' : mail;
    actions.append(apply);
    if (job.jdUrl && safe(job.jdUrl)) { const jd = el('a', 'plain', 'Full description'); jd.href = job.jdUrl; actions.append(jd); }
    card.append(actions);
    list.append(card);
  }
  button.textContent = `See current openings (${jobs.length})`;
  button.hidden = false;
  none.hidden = true;
}

if (button && drawer && typeof drawer.showModal === 'function') {
  button.addEventListener('click', () => drawer.showModal());
  $('.close', drawer).addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.close(); }); // a click on the backdrop
  fetch('jobs.json').then((r) => (r.ok ? r.json() : [])).then(show).catch(() => {});
}
