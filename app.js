// A walk through the house: loading, moving, the plan. render.js draws.
'use strict';
(async () => {
const $ = id => document.getElementById(id), canvas = $('view'), fail = text => { $('note').textContent = text; $('line').style.display = 'none'; $('wait').classList.remove('gone'); };
const NAMES = { entry: 'כניסה', coat: 'פינת מעילים', wc: 'שירותי אורחים', k: 'מטבח', store: 'מזווה', d: 'פינת אוכל', l: 'סלון', patio: 'מרפסת', hall: 'מחשב ומתקן מתח', a: 'חדר עם מיטה אפורה', b: 'חדר עם שולחן איפור', bath: 'אמבטיה', laundry: 'כביסה', c: 'חדר עם מדף כחול', m: 'חדר הורים', suite: 'מקלחת הורים' };
const EYE = 1.53, WALK = 1.9, RUN = 3.4, EXPOSE = .62, BOOST = { suite: 2.5, bath: 1.7, laundry: 1.5, b: 1.75, a: 1.15, m: 1.1, coat: 1.15 };      // eye height as in the game
const house = window.house = {}, touch = matchMedia('(pointer: coarse)').matches; if (touch) document.body.classList.add('touch');
let R; try { R = makeRenderer(canvas, touch); } catch (e) { console.error(e); return fail('כרטיס המסך כאן לא מצליח להציג את הבית.'); }
if (!R) return fail('הדפדפן הזה לא מציג תלת־ממד. אפשר לנסות ב-Chrome או ב-Safari מעודכן.');
if (typeof DecompressionStream == 'undefined') return fail('צריך לעדכן את הדפדפן כדי לראות את הבית.');
let lost = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; fail('התצוגה נעצרה. צריך לרענן את הדף.'); });

// ---------------------------------------------------------------- loading
const get = async (path, as) => { for (let k = 0; ; k++) try { const r = await fetch('data/' + path); if (!r.ok) throw Error(path + ' ' + r.status); return await r[as](); } catch (e) { if (k > 2) throw e; await new Promise(f => setTimeout(f, 600 * (k + 1))); } };
const picture = async path => { const b = await get(path, 'blob'); return createImageBitmap(b, R.PLAIN); };
let H; try { H = await get('house.json', 'json'); } catch (e) { console.error(e); return fail('הבית לא נטען. צריך לבדוק את החיבור ולרענן את הדף.'); }
// how far rooms are from each other: 1 = through a door, .5 = open space; what is more than 2.5 away cannot be seen
const LINKS = { entry: { k: .5, d: .5, l: .5, coat: 1 }, k: { d: .5, store: 1 }, d: { l: .5 }, l: { hall: 1, patio: 1 }, coat: { wc: 1 }, hall: { a: 1, b: 1, bath: 1, c: 1, m: 1 }, bath: { laundry: 1 }, m: { suite: 1 }, patio: { garden: .5, store: 1.5 } };
const ids = Object.keys(H.chunks), far = {}; for (const a of ids) { far[a] = {}; for (const b of ids) far[a][b] = a == b ? 0 : LINKS[a]?.[b] ?? LINKS[b]?.[a] ?? 99; } for (const k of ids) for (const a of ids) for (const b of ids) far[a][b] = Math.min(far[a][b], far[a][k] + far[k][b]);
const order = [...ids].sort((a, b) => far.entry[a] - far.entry[b]), first = order.filter(r => far.entry[r] <= .5), chunks = {};
let done = 0; const steps = first.length + Object.values(H.sheets).reduce((s, x) => s + x.files.length, 0), step = () => { $('fill').style.width = Math.min(100, 100 * ++done / steps) + '%'; };
async function room(id) {
  const c = H.chunks[id], [packed, lm] = await Promise.all([get(`geo_${id}.bin`, 'arrayBuffer'), c.picture ? picture(`lm_${id}.webp`) : null]), head = new Uint8Array(packed, 0, 2);
  const raw = new Uint8Array(head[0] == 31 && head[1] == 139 ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : packed);
  const o = R.room({ ...c, id, boost: BOOST[id] }, raw, lm), p = H.rooms.find(r => r.id == id); if (p) { const xs = p.polygon.map(q => q[0]), ys = p.polygon.map(q => q[1]); o.box = [[Math.min(...xs), Math.min(...ys), 0], [Math.max(...xs), Math.max(...ys), p.ceiling]]; } else o.box = [c.lo, c.hi];
  chunks[id] = o; for (const k in chunks) if (far[id][k] <= 1.5) chunks[k].stale = true;
}

// ---------------------------------------------------------------- where one can stand
const G = H.walk, free = new Uint8Array(G.w * G.h); { let i = 0, v = G.first; for (const n of G.runs) { free.fill(v, i, i += n); v ^= 1; } }
const cell = (x, y) => { const i = Math.floor((x - G.x) / G.step), j = Math.floor((G.y - y) / G.step); return i >= 0 && j >= 0 && i < G.w && j < G.h ? j * G.w + i : -1; }, can = (x, y) => { const c = cell(x, y); return c >= 0 && free[c] == 1; }, middle = c => [G.x + (c % G.w + .5) * G.step, G.y - ((c / G.w | 0) + .5) * G.step];
const inside = (P, x, y) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) != (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r; };
const roomAt = (x, y) => H.rooms.find(r => inside(r.polygon, x, y))?.id;
const nearest = (x, y, reach) => { let b = -1, d = reach * reach; const n = Math.ceil(reach / G.step); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const c = cell(x + i * G.step, y + j * G.step); if (c >= 0 && free[c]) { const [p, q] = middle(c), e = (p - x) ** 2 + (q - y) ** 2; if (e < d) { d = e; b = c; } } } return b; };
const clear = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .03); for (let k = 1; k <= n; k++) if (!can(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return false; return true; };
function route(x, y) {
  const s = nearest(me.x, me.y, .4), e = nearest(x, y, .7); if (s < 0 || e < 0) return null; const from = new Int32Array(free.length).fill(-1), q = [e]; from[e] = e;
  for (let k = 0; k < q.length && from[s] < 0; k++) for (const d of [-1, 1, -G.w, G.w, -G.w - 1, -G.w + 1, G.w - 1, G.w + 1]) { const n = q[k] + d; if (n >= 0 && n < free.length && free[n] && from[n] < 0) { from[n] = q[k]; q.push(n); } }
  if (from[s] < 0) return null; const p = []; for (let c = s; c != e; c = from[c]) p.push(middle(c)); p.push(middle(e));
  const out = []; for (let i = 0; i < p.length - 1;) { let j = Math.min(p.length - 1, i + 90); while (j > i + 1 && !clear(p[i], p[j])) j--; out.push(p[j]); i = j; } return out.length ? out : null;
}
// the roomiest place of every room
const spot = {}; for (const r of H.rooms) { let b = -1, best = -1; for (let c = 0; c < free.length; c++) if (free[c]) { const [x, y] = middle(c); if (!inside(r.polygon, x, y)) continue; let d = 1; for (; d < 14; d++) if (!free[c + d] || !free[c - d] || !free[c + d * G.w] || !free[c - d * G.w]) break; if (d > best) { best = d; b = c; } } if (b >= 0) spot[r.id] = middle(b); }

// ---------------------------------------------------------------- the visitor
const me = { x: -.3, y: 3, yaw: Math.PI / 2, pitch: -.03 }, keys = new Set(), stick = { x: 0, y: 0 }, v = { x: 0, y: 0 }; let path = null, snap = true;
Object.assign(me, window.claude?.hot?.data?.me); window.claude?.hot?.snapshot?.(() => ({ me: { ...me } }));
const hint = $('hint'); let hiding; const tell = t => { hint.textContent = t; hint.classList.remove('gone'); clearTimeout(hiding); hiding = setTimeout(() => hint.classList.add('gone'), 9000); };
const CODES = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', ShiftLeft: 'run', ShiftRight: 'run' }, mapOpen = () => $('map').classList.contains('on');
addEventListener('keydown', e => { if (e.code == 'Escape') return map(false); if (e.code == 'KeyM') return map(!mapOpen()); const k = CODES[e.code]; if (k && !mapOpen()) { keys.add(k); if (k != 'run') path = null; e.preventDefault(); } });
addEventListener('keyup', e => keys.delete(CODES[e.code])); addEventListener('blur', () => keys.clear());
const drags = new Map();
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); drags.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), far: 0 }); canvas.classList.add('held'); });
canvas.addEventListener('pointermove', e => { const d = drags.get(e.pointerId); if (!d) return; const s = (touch ? 1.3 : 1) * fov() / canvas.clientHeight; me.yaw += (e.clientX - d.x) * s; me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch + (e.clientY - d.y) * s)); d.x = e.clientX; d.y = e.clientY; d.far = Math.max(d.far, Math.hypot(d.x - d.x0, d.y - d.y0)); });
const release = e => { const d = drags.get(e.pointerId); drags.delete(e.pointerId); if (!drags.size) canvas.classList.remove('held'); if (d && e.type == 'pointerup' && d.far < 9 && performance.now() - d.t < 350) tap(e.clientX, e.clientY); }; canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
function tap(px, py) { const h = Math.tan(fov() / 2), x = (px / canvas.clientWidth * 2 - 1) * h * canvas.clientWidth / canvas.clientHeight, y = (1 - py / canvas.clientHeight * 2) * h, B = basis(), d = [0, 1, 2].map(k => B.f[k] + B.r[k] * x + B.u[k] * y); if (d[2] > -.03) return; const t = EYE / -d[2]; if (t < 14) path = route(me.x + d[0] * t, me.y + d[1] * t); }
{ const s = $('stick'), k = $('knob'); let id = null; const set = e => { const b = s.getBoundingClientRect(); let x = (e.clientX - b.left - b.width / 2) / 44, y = (e.clientY - b.top - b.height / 2) / 44; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick.x = x; stick.y = -y; path = null; k.style.transform = `translate(${x * 40}px,${y * 40}px)`; }, end = e => { if (e.pointerId == id) { id = null; stick.x = stick.y = 0; k.style.transform = ''; } };
  s.addEventListener('pointerdown', e => { id = e.pointerId; s.setPointerCapture(id); set(e); }); s.addEventListener('pointermove', e => { if (e.pointerId == id) set(e); }); s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end); }
for (const n of ['gesturestart', 'contextmenu']) document.addEventListener(n, e => e.preventDefault());

function walk(dt) {
  const on = k => keys.has(k) ? 1 : 0; let f = on('f') - on('b') + stick.y, r = on('r') - on('l') + stick.x; const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; } me.yaw += (on('tl') - on('tr')) * 1.8 * dt;
  const c = Math.cos(me.yaw), s = Math.sin(me.yaw), sp = on('run') ? RUN : WALK; let gx = (f * c + r * s) * sp, gy = (f * s - r * c) * sp;
  if (path) {
    const p = path[0], dx = p[0] - me.x, dy = p[1] - me.y, d = Math.hypot(dx, dy);
    if (d < (path.length > 1 ? .1 : .05)) { path.shift(); if (!path.length) path = null; }
    else { const q = Math.min(WALK * 1.1, path.length > 1 ? 9 : .3 + d * 3); gx = dx / d * q; gy = dy / d * q; if (!drags.size && path.length > 1) { let a = Math.atan2(dy, dx) - me.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); me.yaw += a * Math.min(1, dt * 1.6); } }
  }
  const k = Math.min(1, dt * (path ? 18 : 9)); v.x += (gx - v.x) * k; v.y += (gy - v.y) * k; let dx = v.x * dt, dy = v.y * dt; const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / .03)); dx /= n; dy /= n; if (Math.hypot(dx, dy) < 1e-6) return;
  steps: for (let i = 0; i < n; i++) {
    if (can(me.x + dx, me.y + dy)) { me.x += dx; me.y += dy; continue; }
    // along the wall
    for (const a of [.35, -.35, .7, -.7, 1.05, -1.05, 1.35, -1.35]) { const p = Math.cos(a), q = Math.sin(a), x = (dx * p - dy * q) * p, y = (dx * q + dy * p) * p; if (can(me.x + x, me.y + y)) { me.x += x; me.y += y; continue steps; } }
    if (path) { path = null; v.x = v.y = 0; } break;
  }
}

// ---------------------------------------------------------------- the plan
const svg = (n, a, p) => { const e = document.createElementNS('http://www.w3.org/2000/svg', n); for (const k in a) e.setAttribute(k, a[k]); p.append(e); return e; }, plan = $('plan'), shapes = {};
for (const r of H.rooms) { const e = shapes[r.id] = svg('polygon', { class: 'room', points: r.polygon.map(p => p[0] + ',' + -p[1]).join(' '), tabindex: 0, role: 'button', 'aria-label': NAMES[r.id] }, plan), jump = () => { go(r.id); map(false); }; e.addEventListener('click', jump); e.addEventListener('keydown', k => { if (k.key == 'Enter' || k.key == ' ') jump(); }); }
for (const o of H.openings) if (/door|arch|sliding/.test(o.type) && !/exterior/.test(o.id)) svg('line', { class: 'gap', x1: o.a[0], y1: -o.a[1], x2: o.b[0], y2: -o.b[1] }, plan);
const AT = { entry: [-.27, 4.6], k: [-4.1, 2], d: [-2.2, 6.9], l: [.05, 10], hall: [4.4, 8.4] };
for (const r of H.rooms) {
  const xs = r.polygon.map(p => p[0]), ys = r.polygon.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), [x, y] = AT[r.id] ?? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], words = NAMES[r.id].split(' '), h = Math.ceil(words.length / 2), lines = NAMES[r.id].length * .19 > w && words.length > 1 ? [words.slice(0, h).join(' '), words.slice(h).join(' ')] : [NAMES[r.id]];
  lines.forEach((t, i) => { svg('text', { x, y: -y + (i - (lines.length - 1) / 2) * .42, style: w < 1.6 ? 'font-size:.29px' : '' }, plan).textContent = t; });
}
const dot = svg('path', { id: 'me', d: 'M.42 0L-.24 .26L-.1 0L-.24 -.26Z' }, plan);
function map(on) { $('map').classList.toggle('on', on); $('open').style.visibility = on ? 'hidden' : ''; keys.clear(); if (on) { dot.setAttribute('transform', `translate(${me.x} ${-me.y}) rotate(${-me.yaw * 180 / Math.PI})`); for (const k in shapes) shapes[k].classList.toggle('here', k == here); $('close').focus({ preventScroll: true }); } else canvas.focus({ preventScroll: true }); }
$('open').onclick = () => map(true); $('close').onclick = () => map(false);
/** Puts the visitor in a room, looking the longest way. */
function go(id) { const p = spot[id], P = H.rooms.find(r => r.id == id)?.polygon; if (!p) return; [me.x, me.y] = p; path = null; v.x = v.y = 0; let best = -1; for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; let d = 0; while (d < 9 && inside(P, p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d)) d += .1; if (d > best) { best = d; me.yaw = a; } } me.pitch = -.12; snap = true; }

// ---------------------------------------------------------------- every frame
const fov = () => { if (house.fov) return house.fov; const a = canvas.clientWidth / canvas.clientHeight; return a > 1 ? 2 * Math.atan(Math.tan(85 * Math.PI / 360) / Math.max(a, 1.2)) : 74 * Math.PI / 180; };      // 85 degrees wide as in the game; an upright phone sees 74 degrees high
const basis = () => { const c = Math.cos(me.pitch), f = [Math.cos(me.yaw) * c, Math.sin(me.yaw) * c, Math.sin(me.pitch)], r = [Math.sin(me.yaw), -Math.cos(me.yaw), 0]; return { f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] }; };
const tone = (id, x, y) => { const q = id == 'hall' && y < 8.5 ? H.study : H.look[id] ?? H.outside, k = (house.expose ?? EXPOSE) * 2 ** q.ev; return q.gain.map((g, i) => g * k * (i == 1 ? .98 : 1)); };
let reach = 2.5; const seenFrom = id => Object.values(chunks).filter(c => far[id][c.id] <= reach).sort((a, b) => far[id][b.id] - far[id][a.id]), MIRRORS = ['bath', 'suite', 'wc', 'coat', 'b', 'hall', 'l', 'd'];
let here = 'entry', gain = tone('entry'), last = performance.now(), quality = 1, slow = 0, count = 0, ready = false;
function draw(now) {
  if (lost) return; requestAnimationFrame(draw); const ms = now - last, dt = Math.min(.05, ms / 1000); last = now; if (!ready) return; walk(dt);
  const r = roomAt(me.x, me.y); if (r && r != here) { here = r; $('place').textContent = NAMES[r]; }
  // the eye gets used to the light of the next room, as in the game
  const goal = tone(house.look ?? here, me.x, me.y), k = snap ? 1 : 1 - Math.exp(-dt / .45); snap = false; gain = gain.map((g, i) => g * (goal[i] / g) ** k);
  // a sharper picture on fast devices, a smaller one where drawing falls behind
  slow += Math.min(ms, 100); if (++count == 45) { const avg = slow / 45; if (avg > 27 && quality > .5) quality = Math.max(.5, quality - .12); else if (avg > 40) reach = 2;      // still too slow: leave out the rooms furthest away
     else if (avg < 17.6 && quality < 1) quality = Math.min(1, quality + .04); slow = count = 0; }
  const ratio = Math.min(devicePixelRatio || 1, touch ? 2 : 1.75) * quality, w = Math.max(1, Math.round(canvas.clientWidth * ratio)), h = Math.max(1, Math.round(canvas.clientHeight * ratio)); if (canvas.width != w || canvas.height != h) { canvas.width = w; canvas.height = h; }
  const c = Object.values(chunks).filter(c => c.stale && c.id != 'garden' && far[here][c.id] <= 2).sort((a, b) => far[here][a.id] - far[here][b.id])[0];
  if (c) { const p = spot[c.id]; c.stale = false; R.reflect(c, [p[0], p[1], 1.5], tone(c.id, ...p), seenFrom(c.id), touch && !MIRRORS.includes(c.id) ? 256 : 512); }
  const drawn = R.view(w, h, basis(), [me.x, me.y, EYE], Math.tan(fov() / 2), gain, seenFrom(here)); Object.assign(window.house, { drawn, ms, quality, here, busy: !!c });
}
Object.assign(house, { me, go, tap, chunks, spot, R });
try {
  requestAnimationFrame(draw); await Promise.all([...Object.entries(H.sheets).sort((a, b) => b[0] - a[0]).map(([s, i], k) => R.sheet(s, k, i, picture, step)), ...first.map(r => room(r).then(step))]);
  here = roomAt(me.x, me.y) ?? 'entry'; $('place').textContent = NAMES[here]; ready = true; $('wait').classList.add('gone'); canvas.focus({ preventScroll: true });
  tell(touch ? 'העיגול משמאל להליכה. גוררים אצבע כדי להסתכל, או נוגעים ברצפה כדי ללכת לשם.' : 'WASD להליכה, גרירה עם העכבר כדי להסתכל. לחיצה על הרצפה הולכת לשם.');
  for (const r of order) if (!chunks[r]) await room(r); window.house.all = true;
} catch (e) { console.error(e); fail('חלק מהבית לא נטען. צריך לבדוק את החיבור ולרענן את הדף.'); }
})();
