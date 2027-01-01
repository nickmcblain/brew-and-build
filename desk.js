// The page is secretly a sheet of paper on a table.
//
// The page stays real DOM the whole time, so text is crisp and selectable and
// links work. A three.js canvas sits ABOVE it (pointer-events: none) and draws
// the table with a transparent, paper-shaped hole. The DOM page is given the
// same perspective as the three.js camera, so it shows through the hole, while
// 3D objects can still cover it and cast shadows on it.
//
// Scene units are CSS pixels: x is measured from the middle of the viewport,
// z is distance down the document, and y is height above the table.
// Native scrolling keeps working while zoomed out: it slides the camera.

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
const SHEET_Y = 5;
const FOV = 35;
const MAX_ZOOM = 2; // 0 = flat page, 1 = resting view of the table, 2 = furthest away

const root = document.documentElement;
const stage = document.getElementById('stage');
const page = document.getElementById('page');
const corner = document.getElementById('corner');
const back = document.getElementById('back');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let supported = 'WebGL2RenderingContext' in window;
let three; // promise for the module
let desk = null; // built scene
let isOpen = false;
let opening = false;
let gesture = null;
let zoom = 0, velocity = 0, target = 0;
let yaw = 0, yawTarget = 0;
let frameId = 0, lastTime = 0, frameCount = 0;

const enabled = () => supported && !calm.matches;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function loadThree() {
  three ||= import(THREE_URL).catch((error) => { three = null; throw error; });
  return three;
}

// ---------- opening and closing ----------

async function open() {
  if (isOpen || opening || !enabled()) return;
  opening = true;
  corner.style.cursor = 'progress';
  try {
    const THREE = await loadThree();
    desk ||= buildDesk(THREE);
  } catch {
    // CDN or WebGL unavailable: stay a plain page.
    supported = false;
    target = 0;
    updateCorner();
    return;
  } finally {
    opening = false;
    corner.style.cursor = '';
  }
  if (target <= 0 || !enabled()) return; // changed their mind while it loaded

  const hadFocus = document.activeElement === corner;
  const scroll = scrollY;
  document.body.style.height = `${root.scrollHeight}px`;
  root.classList.add('zoomed');
  scrollTo(0, scroll);
  document.body.append(desk.canvas);
  back.hidden = false;
  if (hadFocus) back.focus({ preventScroll: true });
  isOpen = true;
  zoom = velocity = yaw = yawTarget = 0;
  lastTime = 0;
  desk.resize();
  requestFrame();
}

function zoomOut() {
  target = 1;
  open();
}

function close() {
  target = 0;
  yawTarget = 0;
}

function flatten() {
  cancelAnimationFrame(frameId);
  frameId = 0;
  target = zoom = velocity = 0;
  gesture = null;
  if (!isOpen) return;
  isOpen = false;
  const hadFocus = document.activeElement === back;
  const scroll = scrollY;
  root.classList.remove('zoomed');
  page.style.transform = page.style.willChange = page.style.background = '';
  document.body.style.height = '';
  scrollTo(0, scroll);
  desk.canvas.remove();
  back.hidden = true;
  if (hadFocus) corner.focus({ preventScroll: true });
}

function updateCorner() { corner.hidden = !enabled(); }

// ---------- frame loop ----------

function requestFrame() { if (!frameId && isOpen && !document.hidden) frameId = requestAnimationFrame(frame); }

function frame(time) {
  frameId = 0;
  const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 1 / 60;
  lastTime = time;

  // Critically damped spring, in small steps so it is stable at low frame rates.
  const stiffness = gesture ? 18 : 6.5;
  for (let i = 0; i < 4; i++) {
    velocity += (stiffness * stiffness * (target - zoom) - 2 * stiffness * velocity) * dt / 4;
    zoom += velocity * dt / 4;
  }
  yaw += (yawTarget - yaw) * (1 - Math.exp(-10 * dt));

  if (target === 0 && !gesture && zoom < 0.0015) return flatten();
  zoom = Math.max(0, zoom);

  const moving = Math.abs(velocity) > 0.002 || Math.abs(target - zoom) > 0.001 || Math.abs(yaw - yawTarget) > 0.0005;
  // At rest only the steam moves, so draw every other frame.
  if (moving || desk.busy() || frameCount++ % 2 === 0) desk.render(time / 1000, moving);
  requestFrame();
}

// ---------- the scene ----------

function buildDesk(THREE) {
  const canvas = document.createElement('canvas');
  canvas.id = 'desk';
  canvas.setAttribute('aria-hidden', 'true');
  // Made here rather than by three.js, which logs an error when WebGL is missing.
  const attributes = { alpha: true, antialias: true, depth: true, stencil: false };
  const context = canvas.getContext('webgl2', attributes);
  if (!context) throw new Error('WebGL unavailable');
  const renderer = new THREE.WebGLRenderer({ canvas, context, ...attributes });
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // the scene is mostly still

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 50, 20000);
  scene.add(new THREE.HemisphereLight(0xfff4e2, 0xa8815c, 1.9));
  const sun = new THREE.DirectionalLight(0xffe6c0, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 3;
  sun.shadow.normalBias = 2;
  scene.add(sun, sun.target);

  const mat = (color, roughness = 0.7, extra) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const mesh = (geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  const drawTexture = (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  };

  // Table top: planks with drawn grain.
  const wood = drawTexture(1024, 1024, (g, w, h) => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const tones = ['#b98555', '#c08d5c', '#b27d4e', '#bd8858'];
    const ph = h / 4;
    for (let p = 0; p < 4; p++) {
      g.save();
      g.beginPath(); g.rect(0, p * ph, w, ph); g.clip();
      g.fillStyle = tones[p]; g.fillRect(0, p * ph, w, ph);
      for (let i = 0; i < 90; i++) {
        const y = p * ph + rnd() * ph, a = 2 + rnd() * 7, f = rnd() * 6.3;
        g.strokeStyle = rnd() > 0.35 ? `rgba(84,46,18,${0.05 + rnd() * 0.13})` : `rgba(255,222,176,${0.04 + rnd() * 0.1})`;
        g.lineWidth = 0.6 + rnd() * 2.2;
        g.beginPath();
        // Whole sine periods, so the texture tiles along the grain.
        for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x / w * Math.PI * 2 + f) * a + Math.sin(x / w * Math.PI * 6 + f) * a * 0.3);
        g.stroke();
      }
      g.restore();
      g.fillStyle = 'rgba(50,24,8,.55)'; g.fillRect(0, p * ph, w, 2.5);
      g.fillStyle = 'rgba(255,226,184,.25)'; g.fillRect(0, p * ph + 2.5, w, 1.5);
    }
  });
  wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
  wood.repeat.set(9, 9);
  const table = mesh(new THREE.PlaneGeometry(10800, 10800), mat(0xffffff, 0.75, { map: wood }));
  table.rotation.x = -Math.PI / 2;
  table.castShadow = false;
  scene.add(table);

  // Light pools around the sheet and falls away at the edges of the table.
  const dusk = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false,
      map: drawTexture(256, 256, (g, w, h) => {
        const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        r.addColorStop(0, 'rgba(45,20,6,0)'); r.addColorStop(0.2, 'rgba(45,20,6,0)'); r.addColorStop(1, 'rgba(45,20,6,.8)');
        g.fillStyle = r; g.fillRect(0, 0, w, h);
      }),
    }),
  );
  dusk.rotation.x = -Math.PI / 2;
  dusk.position.y = 1;
  dusk.renderOrder = -1;
  scene.add(dusk);

  // The hole: replaces the table pixels with transparency plus shadow.
  const holeMaterial = new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.26, blending: THREE.NoBlending });
  const casterMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const paperMaterial = mat(0xfffaf0, 0.9, { side: THREE.DoubleSide });

  // Mug, in the browns of the logo.
  const mug = new THREE.Group();
  {
    const glaze = mat(0x6b3517, 0.32);
    const P = (x, y) => new THREE.Vector2(x, y);
    mug.add(mesh(new THREE.LatheGeometry([P(0, 0), P(84, 0), P(92, 5), P(150, 16), P(153, 20), P(150, 22), P(92, 12), P(0, 11)], 56), mat(0xf6ead2, 0.4)));
    mug.add(mesh(new THREE.LatheGeometry([P(0, 12), P(66, 12), P(76, 18), P(88, 60), P(92, 150), P(92, 172), P(89, 176), P(85, 172), P(84, 150), P(80, 70)], 56), glaze));
    const coffee = mesh(new THREE.CircleGeometry(85, 48), mat(0x2b1207, 0.25), 0, 148, 0);
    coffee.rotation.x = -Math.PI / 2;
    const crema = mesh(new THREE.RingGeometry(74, 85, 48), mat(0xa8672f, 0.6), 0, 148.6, 0);
    crema.rotation.x = -Math.PI / 2;
    const handle = mesh(new THREE.TorusGeometry(44, 11, 12, 32, Math.PI * 1.1), glaze, 86, 100, 0);
    handle.rotation.z = -Math.PI * 0.55;
    mug.add(coffee, crema, handle);
    mug.rotation.y = -0.5;
  }

  // Steam: a few soft puffs that rise and fade.
  const puffMap = drawTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  const puffs = Array.from({ length: 9 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffMap, transparent: true, depthWrite: false }));
    s.renderOrder = 3;
    s.userData.phase = i / 9;
    mug.add(s);
    return s;
  });

  // Wooden toy blocks, and a rocket to go with them.
  const roundedSquare = (size, depth, r) => {
    const s = size / 2 - r;
    const shape = new THREE.Shape([[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: depth - r * 2, bevelThickness: r, bevelSize: r, bevelSegments: 3 });
    g.translate(0, 0, -(depth - r * 2) / 2);
    return g;
  };
  const SIZE = 96;
  const cube = roundedSquare(SIZE, SIZE, 6);
  const letter = new THREE.MeshStandardMaterial({
    transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1,
    map: drawTexture(128, 128, (g) => {
      g.strokeStyle = g.fillStyle = '#fff6e0';
      g.lineWidth = 5; g.strokeRect(10, 10, 108, 108);
      g.font = "bold 92px 'Times New Roman', Times, serif";
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('B', 64, 69);
    }),
  });
  const block = (color, x, level, z, turn, lettered) => {
    const b = new THREE.Group();
    b.add(mesh(cube, mat(color, 0.65)));
    if (lettered) {
      const top = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), letter);
      top.rotation.x = -Math.PI / 2; top.position.y = SIZE / 2 + 0.5;
      const front = new THREE.Mesh(top.geometry, letter);
      front.position.z = SIZE / 2 + 0.5;
      b.add(top, front);
    }
    b.position.set(x, SIZE * (level + 0.5), z);
    b.rotation.y = turn;
    b.userData = { level, y: b.position.y, turn };
    return b;
  };
  const blocks = new THREE.Group();
  blocks.add(
    block(0xe08a3c, -52, 0, 0, 0.12),
    block(0xefd9ab, 54, 0, 14, -0.1),
    block(0x9a5a2a, 4, 1, 6, 0.34, true),
    block(0x8fb7c4, -18, 0, 138, 0.6),
  );

  const rocket = new THREE.Group();
  {
    const P = (x, y) => new THREE.Vector2(x, y);
    const orange = mat(0xe8742a, 0.55);
    rocket.add(mesh(new THREE.LatheGeometry([P(0, 18), P(26, 18), P(38, 60), P(40, 100), P(30, 150)], 36), mat(0xf7ead0, 0.55)));
    rocket.add(mesh(new THREE.LatheGeometry([P(31, 149), P(18, 182), P(0, 204)], 36), orange));
    const glass = mesh(new THREE.SphereGeometry(13, 20, 12), mat(0x8ecbe6, 0.25), 0, 112, 35);
    glass.scale.z = 0.4;
    rocket.add(glass);
    const fin = new THREE.ExtrudeGeometry(
      new THREE.Shape([P(28, 74), P(66, 30), P(66, 0), P(24, 26)]), { depth: 8, bevelSize: 2, bevelThickness: 2, bevelSegments: 2 });
    fin.translate(0, 0, -4);
    for (let i = 0; i < 4; i++) {
      const f = mesh(fin, orange);
      f.rotation.y = Math.PI / 4 + i * Math.PI / 2;
      rocket.add(f);
    }
  }

  // Lying along x, resting on y = 0.
  const stick = (r, length, color, tipColor, sides) => {
    const g = new THREE.Group();
    const body = mesh(new THREE.CylinderGeometry(r, r, length, sides), mat(color, 0.6, { flatShading: sides < 10 }));
    const cone = mesh(new THREE.CylinderGeometry(r * 0.32, r, r * 2.6, sides), mat(sides < 10 ? 0xe9c897 : tipColor, 0.7), 0, length / 2 + r * 1.3, 0);
    const point = mesh(new THREE.ConeGeometry(r * 0.32, r * 0.9, 12), mat(tipColor, 0.6), 0, length / 2 + r * 3.05, 0);
    const axis = new THREE.Group();
    axis.add(body, cone, point);
    axis.rotation.z = -Math.PI / 2;
    axis.position.y = r;
    g.add(axis);
    return g;
  };
  const pencil = stick(11, 300, 0xf0b92c, 0x2a2a2a, 6);
  const crayons = [
    stick(13, 120, 0xd9502e, 0xd9502e, 20),
    stick(13, 120, 0x3f7fa6, 0x3f7fa6, 20),
    stick(13, 96, 0x5d9150, 0x5d9150, 20),
  ];

  const things = [mug, rocket, blocks, pencil, ...crayons];
  scene.add(...things);

  // ---------- fitting it around the page ----------

  let sheet = null;
  let width = 0, height = 0, sheetW = 0, sheetH = 0, sheetX = 0;

  function layoutSheet() {
    if (sheet) { scene.remove(sheet); sheet.traverse((o) => o.geometry?.dispose()); }
    sheet = new THREE.Group();
    const w = sheetW / 2, h = sheetH, c = Math.min(72, sheetW * 0.11);
    // Shape y is negative document y; the top right corner is folded over.
    const shape = new THREE.Shape([[-w, 0], [w - c, 0], [w, -c], [w, -h], [-w, -h]].map(([x, y]) => new THREE.Vector2(x, y)));
    const flat = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const hole = new THREE.Mesh(flat, holeMaterial);
    hole.position.y = SHEET_Y;
    hole.receiveShadow = true;
    const caster = new THREE.Mesh(flat, casterMaterial);
    caster.position.y = SHEET_Y - 1;
    caster.castShadow = true;

    const points = [], index = [], rows = 10;
    for (let i = 0; i <= rows; i++) {
      const s = i / rows, lift = SHEET_Y + 0.5 + c * 0.36 * Math.sin(s * Math.PI * 0.75);
      points.push(w - c, lift, s * c, w - s * c, lift, c);
      if (i) { const k = i * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    const fold = new THREE.BufferGeometry();
    fold.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    fold.setIndex(index);
    fold.computeVertexNormals();
    sheet.add(hole, caster, mesh(fold, paperMaterial));
    scene.add(sheet);

    // Place things relative to the sheet; smaller on a phone-sized sheet.
    const k = clamp(sheetW / 698, 0.56, 1);
    const put = (o, x, y, z, turn) => { o.position.set(x, y, z); o.scale.setScalar(k); if (turn !== undefined) o.rotation.y = turn; };
    put(mug, w + 165 * k, 0, 330 * k + 60);
    put(rocket, -w - 105 * k, 0, 190 * k, 0.3);
    put(blocks, -w - 150 * k, 0, Math.min(h * 0.56, 700), 0.35);
    put(crayons[0], w + 110 * k, 0, h * 0.58, 0.9);
    put(crayons[1], w + 165 * k, 0, h * 0.58 + 50 * k, 0.45);
    put(crayons[2], w + 120 * k, 0, h * 0.58 + 130 * k, -0.35);
    put(pencil, w - 20 * k, SHEET_Y, h - 42 * k, 0.16);
    if (width < 700) {
      // Little table shows beside the sheet on a phone, so bring things into view
      // above its top edge, in its empty bottom margin and close along its sides.
      put(mug, w * 0.34, SHEET_Y, -62);
      put(rocket, -w * 0.6, 0, -40, 0.3);
      put(blocks, -w - 100 * k, 0, h * 0.5, 0.35);
      put(crayons[0], w + 62 * k, 0, h * 0.36, 1.2);
      put(crayons[1], w + 75 * k, 0, h * 0.36 + 80 * k, 0.9);
      put(crayons[2], w + 66 * k, 0, h * 0.72, -1.1);
      put(pencil, w * 0.42, SHEET_Y, h - 36, 0.12);
    }

    dusk.position.z = h / 2;
    dusk.scale.set(Math.max(3600, h * 2.4), Math.max(3600, h * 2.4), 1);
    table.position.z = h / 2;
    const reach = Math.max(h / 2, w + 300) + 120;
    sun.target.position.set(0, 0, h / 2);
    sun.position.set(reach * 0.75, reach * 1.5, h / 2 - reach * 0.6);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 });
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
  }

  function resize() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, width < 700 ? 1.75 : 2));
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const w = page.offsetWidth, h = page.offsetHeight;
    sheetX = page.offsetLeft;
    document.body.style.height = `${h}px`;
    if (w !== sheetW || h !== sheetH) { sheetW = w; sheetH = h; layoutSheet(); }
  }

  // ---------- camera, and the matching CSS transform ----------

  const view = new THREE.Matrix4();
  const aim = new THREE.Vector3();
  let distance = 1;

  function placeCamera() {
    const near = height / 2 / Math.tan(FOV * Math.PI / 360); // one unit is exactly one CSS pixel
    // The resting view stays close enough to read; zooming out further shows the whole table.
    const phone = width < 700;
    const rest = phone ? 0.24 : 0.26;
    const pull = zoom <= 1 ? zoom * rest : rest + (zoom - 1) * (1.5 - rest);
    const tilt = Math.min(zoom, 1) * (phone ? 0.3 : 0.36) + Math.max(0, zoom - 1) * 0.14;
    const turn = smooth(0, 1, zoom) * (phone ? 0.05 : 0.09) + yaw * Math.min(zoom, 1);
    distance = near * (1 + pull);
    aim.set(0, SHEET_Y, scrollY + height / 2);
    camera.position.set(Math.sin(tilt) * Math.sin(turn), Math.cos(tilt), Math.sin(tilt) * Math.cos(turn)).multiplyScalar(distance).add(aim);
    camera.up.set(-Math.sin(turn), 0, -Math.cos(turn));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    // Project the page's plane (origin, x axis, y axis) to screen pixels.
    const e = view.elements;
    const ox = sheetX - width / 2;
    const column = (x, y, z, w) => {
      const cx = e[0] * x + e[4] * y + e[8] * z + e[12] * w;
      const cy = e[1] * x + e[5] * y + e[9] * z + e[13] * w;
      const cw = e[3] * x + e[7] * y + e[11] * z + e[15] * w;
      return [(cx + cw) * width / 2, (cw - cy) * height / 2, cw];
    };
    const X = column(1, 0, 0, 0), Y = column(0, 0, 1, 0), O = column(ox, SHEET_Y, 0, 1);
    const n = O[2];
    const f = (v) => (v / n).toFixed(10);
    // The matrix gives stage positions, so first undo the page's own centring.
    page.style.transform = `translateX(${-sheetX}px) matrix3d(${f(X[0])},${f(X[1])},0,${f(X[2])},${f(Y[0])},${f(Y[1])},0,${f(Y[2])},0,0,1,0,${f(O[0])},${f(O[1])},0,1)`;
  }

  // ---------- tapping the blocks makes them hop ----------

  const ray = new THREE.Raycaster();
  let hopStart = 0;
  function poke(x, y) {
    if (hopStart) return;
    ray.setFromCamera(new THREE.Vector2(x / width * 2 - 1, 1 - y / height * 2), camera);
    if (ray.intersectObject(blocks).length) hopStart = performance.now() / 1000;
  }
  function animateHop(now) {
    if (!hopStart) return;
    let airborne = false;
    for (const b of blocks.children) {
      const { level, y, turn } = b.userData;
      const t = (now - hopStart) / (0.5 + level * 0.22);
      const u = clamp(t, 0, 1);
      if (t < 1) airborne = true;
      b.position.y = y + 4 * u * (1 - u) * (70 + level * 80);
      b.rotation.y = turn + smooth(0, 1, u) * Math.PI / 2 * (level ? 4 : 1);
      if (t >= 1) b.rotation.y = level ? turn : (b.userData.turn = turn);
    }
    if (!airborne) hopStart = 0;
    renderer.shadowMap.needsUpdate = true;
  }

  function render(now, moving) {
    placeCamera();
    animateHop(now);
    for (const s of puffs) {
      const t = (now * 0.14 + s.userData.phase) % 1;
      s.position.set(Math.sin(t * 5 + s.userData.phase * 9) * 16, 160 + t * 190, Math.cos(t * 4 + s.userData.phase * 7) * 12);
      s.scale.setScalar(46 + t * 90);
      s.material.opacity = Math.sin(t * Math.PI) * 0.5;
    }
    canvas.style.opacity = smooth(0, 0.3, zoom);
    const shade = smooth(0, 1, zoom);
    page.style.background = `rgb(255,${Math.round(255 - 3 * shade)},${Math.round(255 - 11 * shade)})`;
    // Composite cheaply while moving, then let the browser redraw the text sharply.
    page.style.willChange = moving ? 'transform' : '';
    renderer.render(scene, camera);
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    flatten();
    desk = null;
  });

  return { canvas, resize, render, poke, busy: () => hopStart > 0, scale: () => height / 2 / Math.tan(FOV * Math.PI / 360) / distance };
}

// ---------- pinch and trackpad zoom ----------

function startGesture() { gesture = { from: isOpen ? target : 0 }; }

function moveGesture(amount) {
  target = clamp(gesture.from + amount, 0, MAX_ZOOM);
  if (!isOpen && target > 0) open();
}

function endGesture() {
  if (!gesture) return;
  const { from } = gesture;
  gesture = null;
  if (from === 0) target = target > 0.12 ? 1 : 0;
  else if (target < 0.75) target = 0;
  if (target === 0) close();
}

const unzoomed = () => !window.visualViewport || visualViewport.scale < 1.02;
const spread = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
// Logarithmic, so pinching in and back out by the same amount cancels out.
const pinchAmount = (ratio) => -1.2 * Math.log2(Math.max(ratio, 0.1));
let pinch = null;

// Pinching out on the flat page is still the browser's own zoom; only pinching
// in past 100%, which otherwise does nothing, is used here.
addEventListener('touchstart', (event) => {
  if (event.touches.length !== 2 || !enabled()) { if (pinch?.claimed) endGesture(); pinch = null; return; }
  pinch = { start: spread(event.touches), claimed: false };
  drag = null;
}, { passive: true });

addEventListener('touchmove', (event) => {
  if (!pinch || event.touches.length !== 2) return;
  const ratio = spread(event.touches) / pinch.start;
  if (!pinch.claimed) {
    if (!isOpen && (ratio > 1.02 || !unzoomed() || !event.cancelable)) { pinch = null; return; }
    if (!isOpen && ratio > 0.985) return;
    pinch.claimed = true;
    startGesture();
  }
  if (event.cancelable) event.preventDefault();
  moveGesture(pinchAmount(ratio));
}, { passive: false });

for (const type of ['touchend', 'touchcancel']) {
  addEventListener(type, () => { if (pinch?.claimed) endGesture(); pinch = null; });
}

// Trackpad pinch arrives as ctrl+wheel with small steps. Real ctrl+wheel page
// zoom (big steps) is left alone on the flat page.
let wheelTimer = 0, wheelSum = 0, wheelUntil = 0;
addEventListener('wheel', (event) => {
  if (!event.ctrlKey || !enabled()) return;
  const now = performance.now();
  if (!isOpen && !gesture) {
    if (now < wheelUntil) { event.preventDefault(); return; } // tail of the pinch that closed it
    if (event.deltaY <= 0 || event.deltaMode !== 0 || event.deltaY >= 50 || !unzoomed()) return;
  }
  event.preventDefault();
  if (!gesture) { startGesture(); wheelSum = 0; }
  wheelSum += clamp(event.deltaY, -30, 30) * 0.012;
  moveGesture(wheelSum);
  wheelUntil = now + 500;
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(endGesture, 220);
}, { passive: false });

// Desktop Safari reports trackpad pinches as gesture events instead.
const touchDevice = navigator.maxTouchPoints > 0;
addEventListener('gesturestart', (event) => { if (isOpen) event.preventDefault(); });
addEventListener('gesturechange', (event) => {
  if (!enabled()) return;
  if (touchDevice) { if (isOpen || pinch?.claimed) event.preventDefault(); return; }
  if (!isOpen && !gesture && (event.scale >= 0.985 || !unzoomed())) return;
  event.preventDefault();
  if (!gesture) startGesture();
  moveGesture(pinchAmount(event.scale));
});
addEventListener('gestureend', () => { if (!touchDevice) endGesture(); });

// ---------- dragging the table ----------

// Sideways turns the view. Up and down scrolls: natively for touch, by hand for
// a mouse. A mouse drag that starts on the paper selects text as usual.
let drag = null, dragged = false;
stage.addEventListener('pointerdown', (event) => {
  dragged = false;
  if (!isOpen || !event.isPrimary || event.button !== 0) return;
  if (event.pointerType === 'mouse') {
    if (page.contains(event.target)) return;
    event.preventDefault();
  }
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
});
stage.addEventListener('mousedown', (event) => { if (isOpen && !page.contains(event.target)) event.preventDefault(); });
addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.id) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.x = event.clientX; drag.y = event.clientY;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.moved > 6) dragged = true;
  yawTarget = clamp(yawTarget - dx * 0.003, -0.6, 0.6);
  if (event.pointerType === 'mouse') scrollBy(0, -dy / desk.scale());
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { drag = null; });
stage.addEventListener('click', (event) => {
  if (isOpen && !dragged && !event.target.closest('a')) desk.poke(event.clientX, event.clientY);
});

// ---------- everything else ----------

corner.addEventListener('click', zoomOut);
back.addEventListener('click', close);
addEventListener('keydown', (event) => { if (event.key === 'Escape' && isOpen) close(); });
addEventListener('resize', () => { if (isOpen) { desk.resize(); requestFrame(); } });
document.addEventListener('visibilitychange', () => { lastTime = 0; requestFrame(); });
// Keep keyboard focus in view: the stage itself must never scroll.
stage.addEventListener('scroll', () => { stage.scrollTop = stage.scrollLeft = 0; });
page.addEventListener('focusin', (event) => {
  if (!isOpen || !event.target.matches(':focus-visible')) return;
  scrollTo({ top: event.target.offsetTop - innerHeight / 2, behavior: 'smooth' });
});
calm.addEventListener('change', () => { if (calm.matches) flatten(); updateCorner(); });
addEventListener('beforeprint', flatten);

updateCorner();

// Fetch three.js quietly after the first sign of life, never during page load.
if (enabled()) {
  const warm = () => {
    for (const type of ['pointermove', 'touchstart', 'keydown']) removeEventListener(type, warm);
    (window.requestIdleCallback || setTimeout)(() => { if (enabled()) loadThree().catch(() => {}); });
  };
  for (const type of ['pointermove', 'touchstart', 'keydown']) addEventListener(type, warm, { passive: true });
}
