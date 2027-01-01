// The world behind the paper: toy blocks, oversized coffee cups, a river of
// coffee, a wooden train. Kept bright so the page's ink stays readable over it.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.min.js';

const TOY = ['#f2785c', '#ffc94d', '#6fb7e8', '#8fce7a', '#f7a8b8', '#f3d9b1', '#b9a0e6'];

export function createWorld(canvas) {
  const phone = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // only still things cast shadows
  renderer.setScissorTest(true);

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog('#ffe0bd', 38, 120);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 220);

  scene.add(new THREE.HemisphereLight('#ffffff', '#f0dcb8', 2.3));
  const sunlight = new THREE.DirectionalLight('#ffe2b0', 2);
  sunlight.position.set(-22, 26, 14);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
  Object.assign(sunlight.shadow.camera, { left: -38, right: 38, top: 34, bottom: -30, near: 1, far: 90 });
  sunlight.shadow.normalBias = 0.06;
  sunlight.shadow.intensity = 0.55;
  scene.add(sunlight);

  // A fixed seed, so it is the same place every time.
  let seed = 7;
  const rand = (a = 1, b) => {
    seed = (seed * 16807) % 2147483647;
    const n = (seed - 1) / 2147483646;
    return b === undefined ? n * a : a + n * (b - a);
  };
  const pick = list => list[Math.floor(rand(list.length))];
  const mat = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
  const add = (geometry, material, parent = scene, shadow = true) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    parent.add(m);
    return m;
  };
  const animated = [];

  // Sun, ground, hills

  const sun = add(new THREE.CircleGeometry(9, 48), new THREE.MeshBasicMaterial({ color: '#fff3b8', fog: false }), scene, false);
  sun.position.set(-20, 21, -110);

  const ground = add(new THREE.CircleGeometry(150, 48), mat('#bfe08f'));
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;

  const hill = new THREE.IcosahedronGeometry(1, 3);
  [[-34, -46, 24, 11, '#a5d188'], [4, -58, 30, 13, '#9ccbb0'], [40, -48, 26, 12, '#b4d98a'],
    [-64, -66, 34, 19, '#a9cfd0'], [66, -72, 36, 20, '#a9cfd0'], [20, -80, 30, 22, '#b9d3dd']]
    .forEach(([x, z, w, h, c]) => {
      const m = add(hill, mat(c), scene, false);
      m.position.set(x, -1, z);
      m.scale.set(w, h, w * 0.6);
    });

  // Coffee river

  const riverX = z => 7 + Math.sin(z * 0.14) * 4.5 - z * 0.05;
  const ribbon = (width, y, color) => {
    const v = [], idx = [];
    for (let i = 0; i <= 90; i++) {
      const z = 24 - i;
      const w = width * (1 + Math.sin(i * 0.5) * 0.06);
      v.push(riverX(z) - w, y, z, riverX(z) + w, y, z);
      if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, mat(color)).castShadow = false;
  };
  ribbon(2.5, 0.03, '#fff0d4');
  ribbon(2, 0.07, '#c98f5e');

  // Cups

  const profile = [[0, 0], [0.5, 0], [0.55, 0.06], [0.78, 0.5], [0.9, 1], [0.95, 1.45], [0.9, 1.5], [0.85, 1.45], [0.8, 1], [0, 0.9]]
    .map(p => new THREE.Vector2(...p));
  const cupG = new THREE.LatheGeometry(profile, 40);
  const handleG = new THREE.TorusGeometry(0.34, 0.085, 10, 24);
  const coffeeG = new THREE.CircleGeometry(0.84, 32);
  const foamG = new THREE.RingGeometry(0.66, 0.84, 32);
  const saucerG = new THREE.CylinderGeometry(1.45, 0.9, 0.12, 40);
  const puffG = new THREE.IcosahedronGeometry(1, 2);

  const steam = steamTexture();

  const taken = [];
  const cup = (x, z, size, color, turn = 0) => {
    const g = new THREE.Group();
    add(saucerG, mat('#fffaf0'), g).position.y = 0.06;
    const body = new THREE.Group();
    body.position.y = 0.12;
    g.add(body);
    add(cupG, mat(color), body);
    const h = add(handleG, mat(color), body);
    h.position.set(1.02, 0.85, 0);
    const c = add(coffeeG, mat('#b97c4c'), body);
    const f = add(foamG, mat('#f2d8b0'), body);
    c.rotation.x = f.rotation.x = -Math.PI / 2;
    c.position.y = 1.3;
    f.position.y = 1.31;
    g.position.set(x, 0, z);
    g.rotation.y = turn;
    g.scale.setScalar(size);
    scene.add(g);
    taken.push([x, z, size * 1.6]);

    const puffs = Array.from({ length: 6 }, (_, i) => {
      const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: steam, transparent: true, depthWrite: false }));
      scene.add(p);
      return { p, phase: i / 6 };
    });
    animated.push(t => puffs.forEach(({ p, phase }) => {
      const k = (t * 0.09 + phase) % 1;
      p.position.set(x + Math.sin(k * 5 + phase * 9) * size * 0.3, size * (1.6 + k * 2), z);
      p.scale.setScalar(size * (0.5 + k * 0.9));
      p.material.opacity = Math.sin(k * Math.PI) * 0.55;
    }));
  };
  cup(-5.5, -3, 3.3, '#fff6e6', -0.5);
  cup(15, -7, 2.5, '#8cc8ee', 0.4);
  cup(1.5, 9, 1.1, '#f58a6c', -0.7);
  cup(-17, 3, 1.7, '#ffcf5c', 0.5);
  cup(3, -22, 3, '#f7b3c0', 0.3);
  cup(-22, -20, 3.4, '#a6d98f', -0.3);
  cup(28, -20, 3.4, '#fff6e6', -0.4);

  // Wooden train, going round the big cup

  const R = 7.4, TX = -5.5, TZ = -3;
  const track = new THREE.Group();
  track.position.set(TX, 0, TZ);
  scene.add(track);
  for (const rr of [R - 0.32, R + 0.32]) {
    const rail = add(new THREE.TorusGeometry(rr, 0.07, 6, 90), mat('#c9955f'), track);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = 0.16;
  }
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.1, 0.28), mat('#e2b985'), 56);
  const o = new THREE.Object3D();
  for (let i = 0; i < 56; i++) {
    const a = i / 56 * Math.PI * 2;
    o.position.set(Math.cos(a) * R, 0.06, Math.sin(a) * R);
    o.rotation.set(0, -a, 0);
    o.updateMatrix();
    sleepers.setMatrixAt(i, o.matrix);
  }
  sleepers.receiveShadow = true;
  track.add(sleepers);

  const box = new THREE.BoxGeometry(1, 1, 1);
  const wheel = new THREE.CylinderGeometry(0.2, 0.2, 0.1, 14).rotateZ(Math.PI / 2);
  const part = (g, c, parent, [x, y, z], [sx, sy, sz] = [1, 1, 1]) => {
    const m = add(g, mat(c), parent, false);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
  };
  const cars = ['#f2785c', '#6fb7e8', '#ffc94d', '#8fce7a'].map((c, i) => {
    const car = new THREE.Group();
    part(box, '#e8c08c', car, [0, 0.5, 0], [0.8, 0.22, 1.35]);
    for (const sx of [-0.38, 0.38]) for (const sz of [-0.42, 0.42]) part(wheel, '#d98b5f', car, [sx, 0.4, sz]);
    if (i === 0) {
      part(new THREE.CylinderGeometry(0.33, 0.33, 0.85, 18).rotateX(Math.PI / 2), c, car, [0, 0.92, 0.22]);
      part(box, c, car, [0, 1.1, -0.42], [0.72, 1, 0.5]);
      part(box, '#ffc94d', car, [0, 1.65, -0.42], [0.9, 0.12, 0.68]);
      part(new THREE.CylinderGeometry(0.16, 0.1, 0.4, 12), '#ffc94d', car, [0, 1.38, 0.4]);
    } else {
      part(box, c, car, [0, 0.92, 0.28], [0.62, 0.62, 0.55]);
      part(box, TOY[i + 3], car, [0, 0.85, -0.34], [0.5, 0.5, 0.5]);
    }
    track.add(car);
    return car;
  });
  animated.push(t => cars.forEach((car, i) => {
    const a = -t * 0.16 + i * 0.215;
    car.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
    car.rotation.y = Math.PI - a;
  }));

  // Scatter blocks and trees wherever there is room

  const free = (x, z, r) =>
    Math.abs(x - riverX(z)) > r + 2.6 &&
    Math.abs(Math.hypot(x - TX, z - TZ) - R) > r + 0.9 &&
    taken.every(([a, b, c]) => Math.hypot(x - a, z - b) > r + c);
  const spot = (r, x0, x1, z0, z1) => {
    for (let i = 0; i < 40; i++) {
      const x = rand(x0, x1), z = rand(z0, z1);
      if (free(x, z, r)) { taken.push([x, z, r]); return [x, z]; }
    }
  };

  const roof = new THREE.CylinderGeometry(0.01, 0.72, 0.8, 4, 1).rotateY(Math.PI / 4).toNonIndexed();
  roof.computeVertexNormals();
  const shapes = {
    cube: [box, []],
    drum: [new THREE.CylinderGeometry(0.5, 0.5, 1, 22), []],
    roof: [roof, []],
    tree: [new THREE.ConeGeometry(0.5, 1, 9), []],
    ball: [puffG, []],
  };
  const put = (kind, x, y, z, sx, sy, sz, turn, color) => shapes[kind][1].push([x, y, z, sx, sy, sz, turn, color]);

  for (let i = 0; i < 85; i++) {
    const s = rand(0.9, 1.7);
    const at = i < 30 ? spot(s * 0.75, -13, 14, -14, 14) : spot(s * 0.8, -38, 38, -34, 9);
    if (!at) continue;
    const [x, z] = at;
    const floors = 1 + Math.floor(rand(z < -8 ? 5 : 3.2));
    let yy = 0;
    for (let f = 0; f < floors; f++) {
      const w = s * (1 - f * 0.07), h = s * rand(0.7, 1.1);
      put(rand() < 0.72 ? 'cube' : 'drum', x + rand(-0.08, 0.08) * s, yy + h / 2, z, w, h, w, rand(-0.35, 0.35), pick(TOY));
      yy += h;
    }
    const top = rand();
    if (top < 0.55) put('roof', x, yy + s * 0.36, z, s * 0.95, s * 0.9, s * 0.95, rand(-0.3, 0.3), pick(TOY));
    else if (top < 0.75) put('ball', x, yy + s * 0.38, z, s * 0.38, s * 0.38, s * 0.38, 0, pick(TOY));
  }
  for (let i = 0; i < 110; i++) {
    const at = i < 45 ? spot(0.45, -14, 15, -14, 16) : spot(0.6, -44, 44, -40, 12);
    if (!at) continue;
    const h = rand(1.1, 2.3);
    put('drum', at[0], 0.2, at[1], 0.2, 0.4, 0.2, 0, '#d9a674');
    put('tree', at[0], 0.3 + h / 2, at[1], h * 0.62, h, h * 0.62, 0, pick(['#7cc28a', '#93cf78', '#69b79a']));
  }
  // Clouds
  for (const [x, y, z, s] of [[-26, 17, -42, 2.4], [14, 21, -50, 3], [36, 15, -44, 2.3], [-6, 25, -56, 2.6], [-46, 24, -60, 3.4], [4, 14, -36, 1.4]]) {
    for (let k = 0; k < 5; k++) {
      const q = s * (1 - Math.abs(k - 2) * 0.24);
      put('ball', x + (k - 2) * s * 0.95, y + q * 0.25, z + rand(-1, 1), q, q * 0.72, q, 0, '#ffffff');
    }
  }
  for (const [geometry, items] of Object.values(shapes)) {
    const m = new THREE.InstancedMesh(geometry, mat('#ffffff'), items.length);
    items.forEach(([x, y, z, sx, sy, sz, turn, color], i) => {
      o.position.set(x, y, z);
      o.rotation.set(0, turn, 0);
      o.scale.set(sx, sy, sz);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, new THREE.Color(color));
    });
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    scene.add(m);
  }

  // Balloons

  const envelope = new THREE.LatheGeometry(
    [[0.16, -1.25], [0.5, -0.8], [0.86, -0.25], [1, 0.25], [0.92, 0.65], [0.6, 1], [0, 1.15]].map(p => new THREE.Vector2(...p)), 24);
  const balloon = (x, y, z, s, a, b) => {
    const g = envelope.toNonIndexed();
    const p = g.attributes.position, colors = [], A = new THREE.Color(a), B = new THREE.Color(b);
    for (let i = 0; i < p.count; i += 3) {
      const cx = p.getX(i) + p.getX(i + 1) + p.getX(i + 2), cz = p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2);
      const c = Math.floor((Math.atan2(cz, cx) + Math.PI) / (Math.PI / 6)) % 2 ? A : B;
      for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const group = new THREE.Group();
    add(g, mat('#ffffff', { vertexColors: true }), group, false);
    part(box, '#d9a066', group, [0, -1.75, 0], [0.32, 0.26, 0.32]);
    for (const sx of [-0.13, 0.13]) for (const sz of [-0.13, 0.13]) part(box, '#c9955f', group, [sx, -1.45, sz], [0.02, 0.5, 0.02]);
    group.scale.setScalar(s);
    scene.add(group);
    animated.push(t => {
      group.position.set(x + Math.sin(t * 0.13 + x) * 0.9, y + Math.sin(t * 0.4 + z) * 0.35, z);
      group.rotation.y = t * 0.08 + x;
    });
  };
  balloon(6, 12.5, -12, 2.1, '#f2785c', '#fff3dc');
  balloon(-13, 13, -16, 2.3, '#6fb7e8', '#ffc94d');
  balloon(20, 11, -18, 1.9, '#8fce7a', '#fff3dc');
  balloon(-2, 17, -30, 1.9, '#f7a8b8', '#b9a0e6');
  balloon(-27, 15, -26, 2.2, '#ffc94d', '#f2785c');

  // Paper planes and paper boats

  const fold = tri => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
    g.computeVertexNormals();
    return g;
  };
  const paper = mat('#ffffff', { side: THREE.DoubleSide });
  const planeG = fold([
    [0, 0, 1.2], [-0.75, 0.12, -0.7], [-0.1, 0.05, -0.7], [0, 0, 1.2], [0.1, 0.05, -0.7], [0.75, 0.12, -0.7],
    [0, 0, 1.2], [-0.1, 0.05, -0.7], [0, -0.38, -0.7], [0, 0, 1.2], [0, -0.38, -0.7], [0.1, 0.05, -0.7]]);
  [[-3, 8.6, 1, 7, 0.22, 0], [5, 10.5, -6, 11, -0.16, 2], [0, 7, 4, 9, 0.18, 4]].forEach(([x, y, z, rad, speed, off]) => {
    const m = add(planeG, paper, scene, false);
    animated.push(t => {
      const a = t * speed + off;
      m.position.set(x + Math.cos(a) * rad, y + Math.sin(a * 2) * 0.7, z + Math.sin(a) * rad * 0.6);
      m.rotation.set(0, -a + (speed < 0 ? Math.PI : 0), speed < 0 ? -0.35 : 0.35);
    });
  });
  const boatG = fold([
    [-1, 0.5, 0], [0, 0, 0.32], [1, 0.5, 0], [-1, 0.5, 0], [1, 0.5, 0], [0, 0, -0.32],
    [-1, 0.5, 0], [-0.5, 0, 0], [0, 0, 0.32], [1, 0.5, 0], [0, 0, 0.32], [0.5, 0, 0],
    [-0.5, 0.25, 0.1], [0.5, 0.25, 0.1], [0, 1.15, 0], [-0.5, 0.25, -0.1], [0.5, 0.25, -0.1], [0, 1.15, 0]]);
  [0, 0.34, 0.7].forEach(off => {
    const m = add(boatG, paper, scene, false);
    animated.push(t => {
      const z = -34 + ((t * 0.013 + off) % 1) * 56;
      m.position.set(riverX(z), 0.08 + Math.sin(t * 1.4 + off * 9) * 0.05, z);
      m.rotation.set(0, Math.PI / 2 + Math.atan2(riverX(z + 0.5) - riverX(z - 0.5), 1), Math.sin(t + off * 7) * 0.06);
    });
  });

  let width = 1, height = 1, time = 20;
  let sway = 0, lift = 0;
  renderer.shadowMap.needsUpdate = true;

  return {
    resize(w, h) {
      width = w;
      height = h;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.fov = w < h ? 58 : 44;
      camera.updateProjectionMatrix();
    },
    render({ x, y, r, scroll, dt }) {
      time += dt;
      for (const f of animated) f(time);
      // Like an eye at a hole in a wall: lean one way, see further the other.
      const ease = 1 - Math.exp(-dt * 6);
      sway += ((x / width - 0.5) * -5 - sway) * ease;
      lift += ((y / height - 0.5) * 2.5 - lift) * ease;
      camera.position.set(sway, 11.5 - scroll * 3.5 + lift, 27 - scroll * 5);
      camera.lookAt(0, 5.4 - scroll * 2.4, -4);
      // Only the pixels inside the hole are drawn.
      const pad = 2;
      const left = Math.max(0, Math.floor(x - r - pad)), top = Math.max(0, Math.floor(y - r - pad));
      const right = Math.min(width, Math.ceil(x + r + pad)), bottom = Math.min(height, Math.ceil(y + r + pad));
      renderer.setScissor(left, height - bottom, Math.max(1, right - left), Math.max(1, bottom - top));
      renderer.render(scene, camera);
    },
  };
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#7cc4ea');
  grad.addColorStop(0.3, '#bfe0ea');
  grad.addColorStop(0.5, '#ffdcae');
  grad.addColorStop(1, '#ffe0bd');
  g.fillStyle = grad;
  g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function steamTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
