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

// Join the mission: two beams, each following a satellite we never see. Without motion the drawing stands still.
const beams = [...document.querySelectorAll('.steer')];
if (beams.length && 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const page = $('#careers'), PASS = 11, WAIT = 2.6; // seconds: one pass; time for the solar array to unfold first
  const parts = beams.map((el) => {
    const feeds = el.dataset.feeds.split(' ').map((p) => p.split(',').map(Number)), wide = [...feeds].sort((p, q) => p[0] - q[0]);
    return { el, feeds, wide: [wide[0], wide.at(-1)], fan: $('.radio', el), cone: $('.cone', el) };
  });
  let clock = -WAIT, last = 0, running = false;
  const draw = () => parts.forEach(({ el, feeds, wide, fan, cone }, n) => {
    const t = ((Math.max(0, clock) / PASS) + 0.12 + n * 0.45) % 1; // the second satellite is about half a pass ahead
    const to = `L${((n ? -40 : -640) + 680 * t).toFixed(1)} 900`; // one keeps to the left, the other to the right
    fan.setAttribute('d', feeds.map((f) => `M${f}${to}`).join(''));
    cone.setAttribute('d', `M${wide[0]}${to}L${wide[1]}Z`);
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
