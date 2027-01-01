// The page is a sheet of paper with a world behind it. This file cuts the hole.
// Mouse: the hole follows the cursor; press and hold empty paper to open it wide.
// Touch: press and hold empty paper (or touch the pinprick), then drag.
// Let go, leave the page or press Esc and it is plain paper again.
//
// The canvas sits over the page with mix-blend-mode: multiply, so white paper
// becomes the world while black ink stays printed on top, readable and selectable.

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const pinhole = document.getElementById('pinhole');

const HOLD_MS = 220;
const SLOP = 8;
const FINGER_LIFT = 56; // the hole sits above the fingertip so it can be seen

let world = null;
let loading = null;
let failed = !window.WebGL2RenderingContext;
let canvas, rim;

let x = 0, y = 0;             // where the hole is
let tx = 0, ty = 0;           // where it is heading
let r = 0;                    // its radius
let mode = 'closed';          // closed | peek | wide | touch
let overLink = false;
let dismissed = false;        // Esc pressed
let frame = 0, last = 0;
let holdTimer = 0;
let start = null;

const enabled = () => !reduced.matches && !failed;

function load() {
  if (loading || !enabled()) return;
  loading = import('./world.js').then(({ createWorld }) => {
    canvas = document.createElement('canvas');
    rim = document.createElement('div');
    for (const el of [canvas, rim]) el.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;mix-blend-mode:multiply;display:none;z-index:1';
    rim.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;border-radius:50%;display:none;z-index:2;' +
      'box-shadow:inset 0 3px 9px rgba(0,0,0,.45),inset 0 0 2px rgba(0,0,0,.5),0 1px 0 rgba(0,0,0,.06)';
    world = createWorld(canvas);
    canvas.addEventListener('webglcontextlost', fail);
    document.body.append(canvas, rim);
    resize();
    wake();
  }).catch(fail);
}

// No WebGL or no CDN: carry on as an ordinary page.
function fail() {
  failed = true;
  world = null;
  mode = 'closed';
  cancelAnimationFrame(frame);
  frame = 0;
  canvas?.remove();
  rim?.remove();
  pinhole.hidden = true;
  document.body.style.userSelect = document.body.style.webkitUserSelect = '';
}

function resize() {
  world?.resize(document.documentElement.clientWidth, innerHeight);
  wake();
}

function targetRadius() {
  if (!enabled() || dismissed) return 0;
  const w = innerWidth, h = innerHeight;
  if (mode === 'wide') return Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 20;
  if (mode === 'touch') return Math.min(150, w * 0.34);
  if (mode === 'peek') return overLink ? 0 : 100;
  return 0;
}

function wake() {
  if (!world || frame || document.hidden) return;
  if (r === 0 && targetRadius() === 0) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

function tick(now) {
  frame = 0;
  const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
  last = now;
  const target = targetRadius();
  if (r === 0) { x = tx; y = ty; }
  const follow = 1 - Math.exp(-dt * 22);
  x += (tx - x) * follow;
  y += (ty - y) * follow;
  r += (target - r) * (1 - Math.exp(-dt * (mode === 'wide' ? 2.6 : 9)));

  if (target === 0 && r < 1) {
    r = 0;
    canvas.style.display = rim.style.display = 'none';
    return; // nothing to see, so nothing runs
  }

  const scrollable = document.documentElement.scrollHeight - innerHeight;
  const scroll = scrollable > 0 ? Math.min(1, Math.max(0, scrollY / scrollable)) : 0;
  world.render({ x, y, r, scroll, dt });
  canvas.style.clipPath = `circle(${r}px at ${x}px ${y}px)`;
  rim.style.width = rim.style.height = `${r * 2}px`;
  rim.style.transform = `translate(${x - r}px, ${y - r}px)`;
  canvas.style.display = rim.style.display = 'block';
  frame = requestAnimationFrame(tick);
}

const isLink = el => !!el?.closest?.('a');

function nearPinhole(px, py) {
  const b = pinhole.getBoundingClientRect();
  return !pinhole.hidden && Math.hypot(px - b.x - b.width / 2, py - b.y - b.height / 2) < 26;
}

// Empty paper: no link, and no line of text under the point.
function isEmpty(el, px, py) {
  if (!el || isLink(el)) return false;
  if (!el.closest('p, li, h1, h2')) return true;
  const range = document.createRange();
  range.selectNodeContents(el);
  return ![...range.getClientRects()].some(b =>
    px > b.left - 6 && px < b.right + 6 && py > b.top - 3 && py < b.bottom + 3);
}

function lockSelection(on) {
  const s = document.body.style;
  s.userSelect = s.webkitUserSelect = s.webkitTouchCallout = on ? 'none' : '';
}

function close() {
  clearTimeout(holdTimer);
  start = null;
  mode = 'closed';
  lockSelection(false);
  wake();
}

// Mouse and pen hover

addEventListener('pointermove', e => {
  if (e.pointerType === 'touch' || !enabled()) return;
  load();
  tx = e.clientX;
  ty = e.clientY;
  overLink = isLink(e.target);
  if (mode === 'closed') mode = 'peek';
  if (start && mode === 'peek' && Math.hypot(tx - start.x, ty - start.y) > SLOP) {
    clearTimeout(holdTimer); // a drag is a text selection, leave it alone
    start = null;
  }
  wake();
});

addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch' || e.button !== 0 || !enabled() || dismissed) return;
  if (!isEmpty(e.target, e.clientX, e.clientY)) return;
  start = { x: e.clientX, y: e.clientY };
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    if (!world) return;
    mode = 'wide';
    lockSelection(true);
    wake();
  }, HOLD_MS);
});

function release(e) {
  if (e.pointerType === 'touch') return;
  clearTimeout(holdTimer);
  start = null;
  if (mode === 'wide') {
    mode = 'peek';
    lockSelection(false);
  }
  wake();
}
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
document.documentElement.addEventListener('pointerleave', e => {
  if (e.pointerType !== 'touch') close();
});

// Touch. Scrolling, tapping links and long-pressing text are left to the browser.

addEventListener('touchstart', e => {
  load();
  if (!enabled()) return;
  if (e.touches.length > 1) return close();
  const t = e.touches[0];
  const onPinhole = nearPinhole(t.clientX, t.clientY);
  if (!onPinhole && !isEmpty(e.target, t.clientX, t.clientY)) return;
  start = { x: t.clientX, y: t.clientY };
  lockSelection(true);
  const open = () => {
    if (!start) return;
    tx = start.x;
    ty = start.y - FINGER_LIFT;
    dismissed = false;
    mode = 'touch';
    wake();
  };
  clearTimeout(holdTimer);
  if (onPinhole) open();
  else holdTimer = setTimeout(open, HOLD_MS);
}, { passive: true });

addEventListener('touchmove', e => {
  if (!start) return;
  const t = e.touches[0];
  if (mode === 'touch') {
    if (e.cancelable) e.preventDefault(); // the finger is moving the hole, not the page
    tx = t.clientX;
    ty = t.clientY - FINGER_LIFT;
    wake();
  } else if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > SLOP) {
    close(); // it was a scroll
  }
}, { passive: false });

addEventListener('touchend', close);
addEventListener('touchcancel', close);
addEventListener('contextmenu', e => {
  if (mode === 'touch') e.preventDefault();
  else if (mode === 'wide') close();
});

// Everything else

addEventListener('scroll', () => {
  if (mode === 'peek') overLink = isLink(document.elementFromPoint(tx, ty));
  wake();
}, { passive: true });
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  dismissed = !dismissed;
  if (dismissed) close();
  wake();
});
addEventListener('resize', resize);
addEventListener('blur', close);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    frame = 0;
  } else wake();
});

function applyPreference() {
  pinhole.hidden = !enabled();
  if (!enabled()) {
    close();
    r = 0;
    cancelAnimationFrame(frame);
    frame = 0;
    if (canvas) canvas.style.display = rim.style.display = 'none';
  } else warm();
}

// Fetch the world once the page is idle so the first touch is not a wait.
function warm() {
  if (navigator.connection?.saveData) return;
  const go = () => window.requestIdleCallback ? requestIdleCallback(load, { timeout: 4000 }) : setTimeout(load, 1200);
  if (document.readyState === 'complete') go();
  else addEventListener('load', go, { once: true });
}

reduced.addEventListener('change', applyPreference);
applyPreference();
