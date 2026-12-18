// Aree esterne di Villa Franca: lotto, prato che scende al lago, spiaggia privata, parcheggio.
// Confini e posizioni dalla "Planimetria generale" 1:500 della tavola di progetto; arredi del
// giardino e alberi dalle foto dell'annuncio (posizioni indicative).
// Stesse coordinate del modello interno: X cresce verso sud, Y verso la strada; il lago è a Y negativo.
// Quota 0 = pavimento del piano primo; il piano terra è a -3,70.
import * as THREE from "three";

export const GROUND_FLOOR = -3.7;
const WATER = -6.25;
const BASE = -7.4;

/** Confine del lotto (semplificato a poligono convesso), in senso orario visto dall'alto. */
const LOT: [number, number][] = [[-0.9, 17.7], [-8.2, -40.5], [19.8, -38.1], [25.2, -29.7], [27.4, 19.3]];
/** Insenatura con la spiaggia privata, davanti alla metà nord della casa. */
const INLET = { x0: 0.3, x1: 8.4, y0: -40, y1: -31 };

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };

/** Quota del terreno: prato in lieve discesa verso il lago, scarpata verso la strada a monte. */
export function groundAt(x: number, y: number): number {
  let h = y < 8.5 ? GROUND_FLOOR - 0.05 - 1.45 * smooth((-y - 2) / 36) : GROUND_FLOOR - 0.05 + 3.15 * smooth((y - 8.5) / 4);
  const dx = Math.max(INLET.x0 - x, 0, x - INLET.x1), dy = Math.max(INLET.y0 - y, 0, y - INLET.y1);
  const k = 1 - clamp01(Math.hypot(dx, dy) / 0.5);
  if (k > 0) h += (THREE.MathUtils.lerp(-5.75, -6.7, clamp01((INLET.y1 - y) / 7)) - h) * smooth(k);
  return h;
}

export interface SiteLabel { at: [number, number, number]; it: [string, string?]; en: [string, string?] }
export const SITE_LABELS: SiteLabel[] = [
  { at: [7.7, 3.0, 2.2], it: ["Villa Franca", "appartamento al piano primo"], en: ["Villa Franca", "first-floor apartment"] },
  { at: [4.3, -35.2, -4.6], it: ["Spiaggia privata", "kayak e SUP"], en: ["Private beach", "kayaks and SUP"] },
  { at: [12.6, -34.2, -3.9], it: ["Solarium", "sdraio e ombrellone"], en: ["Sun deck", "loungers and parasol"] },
  { at: [17.6, -35.6, -4.2], it: ["Barbecue"], en: ["Barbecue"] },
  { at: [-3.4, -31.5, -4.2], it: ["Ping pong"], en: ["Table tennis"] },
  { at: [-2.8, -12.5, -2.6], it: ["Pranzo all’aperto"], en: ["Outdoor dining"] },
  { at: [11, -20, -4.4], it: ["Prato", "fino al lago"], en: ["Lawn", "down to the lake"] },
  { at: [23.8, 15, 0.6], it: ["Parcheggio", "cancello sulla strada"], en: ["Parking", "gate on the road"] },
  { at: [6, -45.5, -5.6], it: ["Lago di Como"], en: ["Lake Como"] },
];
/** Ingombro da inquadrare nella vista "giardino e lago". */
export const SITE_BOUNDS = new THREE.Box3(new THREE.Vector3(-8.5, -6.5, -50), new THREE.Vector3(27.5, 2.5, 19.5));

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function buildSite(root: THREE.Group) {
  const std = (color: number, rough = 0.95, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
  const M = {
    lawn: std(0x9bbb6a), earth: std(0xcfc6b6), stone: std(0xb7b1a6), flag: std(0xbdb5a8), wall: std(0xf6f2ea), white: std(0xfbfaf7, 0.7),
    yellow: std(0xe9b72f, 0.8), hedge: std(0x5f8a4b), tree: std(0x6f9a54), pine: std(0x4f7d4a), cypress: std(0x3f6a45), maple: std(0xb6473c),
    trunk: std(0x7a6552), wood: std(0xb9a58a), steel: std(0xc9ccce, 0.4, { metalness: 0.5 }), dark: std(0x3a3835, 0.7), sand: std(0xd9d2c2),
    blue: std(0x2f6fb3, 0.6), red: std(0xd8452f, 0.6), kayak: std(0xf2c230, 0.6), canopy: std(0x8fa58a, 0.9), linen: std(0xf4f1ea),
    water: new THREE.MeshStandardMaterial({ color: 0x6fa8c4, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.86 }),
  };
  // Alberi e siepi stanno in un gruppo a parte: nelle viste degli interni coprirebbero la casa.
  const veg = new THREE.Group();
  root.add(veg);
  let parent: THREE.Object3D = root;
  const add = <T extends THREE.Object3D>(o: T, cast = true, receive = true) => {
    o.traverse((m) => { m.castShadow = cast; m.receiveShadow = receive; });
    parent.add(o);
    return o;
  };
  /** Parallelepipedo in pianta fra le quote z0 e z1 (assolute). */
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0), mat);
    m.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2);
    return add(m);
  };
  /** Come `box`, ma le quote sono misurate dal terreno nel centro dell'oggetto. */
  const onGround = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: THREE.Material) => {
    const g = groundAt((x0 + x1) / 2, (y0 + y1) / 2);
    return box(x0, y0, x1, y1, g + z0, g + z1, mat);
  };
  const cyl = (x: number, y: number, r0: number, r1: number, z0: number, z1: number, mat: THREE.Material, seg = 20) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, z1 - z0, seg), mat);
    m.position.set(x, groundAt(x, y) + (z0 + z1) / 2, y);
    return add(m);
  };
  const blob = (x: number, y: number, z: number, rx: number, rz: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), mat);
    m.scale.set(rx, rz, rx);
    m.position.set(x, groundAt(x, y) + z, y);
    return add(m);
  };

  // --- terreno: griglia ritagliata sul confine del lotto, con i fianchi chiusi come in un plastico
  const planes = LOT.map((a, i) => {
    const b = LOT[(i + 1) % LOT.length];
    const n = new THREE.Vector3(-(b[1] - a[1]), 0, b[0] - a[0]).normalize(); // verso l'interno
    return new THREE.Plane(n, -(n.x * a[0] + n.z * a[1]));
  });
  M.lawn.clippingPlanes = planes;
  const X0 = -9, X1 = 28, Y0 = -41.5, Y1 = 20, STEP = 0.4;
  const nx = Math.round((X1 - X0) / STEP), ny = Math.round((Y1 - Y0) / STEP);
  const tg = new THREE.PlaneGeometry(X1 - X0, Y1 - Y0, nx, ny).rotateX(-Math.PI / 2).translate((X0 + X1) / 2, 0, (Y0 + Y1) / 2);
  const tp = tg.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(tp.count * 3);
  const grass = new THREE.Color(0x9bbb6a), sand = new THREE.Color(0xd4ccba), c = new THREE.Color(), r = rng(11);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getZ(i), h = groundAt(x, y);
    tp.setY(i, h);
    const inBeach = x > INLET.x0 - 0.6 && x < INLET.x1 + 0.6 && y < INLET.y1 + 0.6;
    c.copy(inBeach ? sand : grass).multiplyScalar(0.94 + r() * 0.1);
    col.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute("color", new THREE.BufferAttribute(col, 3));
  tg.computeVertexNormals();
  M.lawn.vertexColors = true; M.lawn.color.set(0xffffff);
  add(new THREE.Mesh(tg, M.lawn), false, true);
  LOT.forEach((a, i) => {
    const b = LOT[(i + 1) % LOT.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(len / STEP);
    const pos: number[] = [], idx: number[] = [];
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n, y = a[1] + ((b[1] - a[1]) * k) / n;
      pos.push(x, groundAt(x, y), y, x, BASE, y);
      if (k < n) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 2, k * 2 + 1, k * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const m = i === 1 ? M.stone.clone() : M.earth.clone(); // lato lago: muro di sponda in pietra
    m.side = THREE.DoubleSide;
    add(new THREE.Mesh(g, m), false, true);
  });

  // --- lago: specchio d'acqua oltre la sponda e dentro l'insenatura
  const lake = new THREE.Shape([new THREE.Vector2(-8.25, 40.4), new THREE.Vector2(19.85, 38.0), new THREE.Vector2(19.85, 50), new THREE.Vector2(-8.25, 50)]);
  const lg = new THREE.ExtrudeGeometry(lake, { depth: WATER - BASE, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, BASE, 0);
  add(new THREE.Mesh(lg, M.water), false, true);
  box(INLET.x0 - 0.3, -40.6, INLET.x1 + 0.3, INLET.y1 + 0.3, BASE + 0.01, WATER, M.water).castShadow = false;
  // muretti bianchi dell'insenatura, blocco e scaletta per il bagno
  onGround(INLET.x1 + 0.1, -38.6, INLET.x1 + 0.5, -32, 0, 0.75, M.white);
  onGround(INLET.x0 - 0.5, -38.9, INLET.x0 - 0.1, -32, 0, 0.75, M.white);
  onGround(10.2, -38.3, 11.6, -37.6, 0, 0.7, M.white);
  for (const dx of [0, 0.45]) box(9.2 + dx, -38.42, 9.25 + dx, -38.37, WATER - 0.4, groundAt(9.4, -38) + 0.9, M.steel);
  // kayak e SUP sulla ghiaia
  const hull = (x: number, y: number, mat: THREE.Material, rot: number, len = 1.7) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, len * 2 - 0.6, 6, 12), mat);
    m.scale.set(1, 0.45, 1); m.rotation.set(Math.PI / 2, 0, rot);
    m.position.set(x, groundAt(x, y) + 0.16, y);
    add(m);
  };
  hull(2.6, -33.4, M.red, 1.3); hull(4.4, -33.0, M.kayak, 1.45); hull(6.4, -33.5, M.white, 1.2, 1.5);

  // --- piano terra (solo volume), con le tapparelle gialle e la pietra della testata sud
  const GF: [number, number, number, number][] = [
    [-0.37, -0.35, 12.62, 5.37], [1.9, 5.37, 9.01, 6.13], [8.67, 6.13, 15.76, 7.97], [9.01, 4.16, 15.76, 6.13], [12.62, 0.73, 15.76, 4.16],
  ];
  for (const [x0, y0, x1, y1] of GF) box(x0, y0, x1, y1, GROUND_FLOOR - 0.4, -0.3, M.wall);
  box(5.6, -0.39, 10.6, -0.35, -3.45, -1.15, M.yellow); box(1.0, -0.39, 3.4, -0.35, -2.6, -1.35, M.yellow);
  box(13.4, 0.69, 14.9, 0.73, -2.6, -1.35, M.yellow);
  box(15.76, 0.73, 15.8, 7.97, GROUND_FLOOR, -0.3, M.stone); box(12.58, -0.35, 12.62, 0.73, GROUND_FLOOR, -0.3, M.stone);
  box(12.62, 0.69, 13.3, 0.73, GROUND_FLOOR, -0.3, M.stone); box(15.0, 0.69, 15.8, 0.73, GROUND_FLOOR, -0.3, M.stone);

  // --- scala esterna: due rampe con pianerottolo, dal giardino alla porta d'ingresso
  const RISE = -GROUND_FLOOR / 24, TREAD = 0.279;
  const stair = std(0xbfc2c2, 0.6);
  for (let i = 0; i < 9; i++) box(15.76, 2.22 + i * TREAD, 16.97, 2.22 + (i + 1) * TREAD, -(i + 1) * RISE - 0.07, -(i + 1) * RISE, stair);
  box(15.76, 4.73, 18.27, 5.94, -9 * RISE - 0.1, -9 * RISE, stair);
  for (let i = 0; i < 15; i++) box(17.03, 4.73 - (i + 1) * 0.27, 18.27, 4.73 - i * 0.27, -(10 + i) * RISE - 0.07, -(10 + i) * RISE, stair);
  box(16.97, 2.22, 17.03, 4.73, -9 * RISE - 0.1, 0.9, M.steel).scale.set(0.5, 1, 1);
  for (const [x, y] of [[18.2, 5.87], [15.83, 5.87], [18.2, 0.75], [17.1, 0.75]]) box(x - 0.04, y - 0.04, x + 0.04, y + 0.04, GROUND_FLOOR, -9 * RISE, M.steel);

  // --- lastricati in pietra: attorno alla scala, verso il lago, solarium
  const paving = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.round(Math.max(x1 - x0, y1 - y0) / 1.1)), alongY = y1 - y0 > x1 - x0;
    for (let k = 0; k < n; k++) {
      const a = k / n, b = (k + 1) / n;
      if (alongY) onGround(x0, y0 + (y1 - y0) * a + 0.04, x1, y0 + (y1 - y0) * b - 0.04, -0.2, 0.04, M.flag);
      else onGround(x0 + (x1 - x0) * a + 0.04, y0, x0 + (x1 - x0) * b - 0.04, y1, -0.2, 0.04, M.flag);
    }
  };
  paving(16.0, -1.5, 20.5, 8.2); paving(17.6, -30, 18.8, -1.5); paving(9.6, -37.4, 15.6, -31.2);
  // gradini nella scarpata, dal giardino al parcheggio
  for (let i = 0; i < 12; i++) box(19.2, 8.4 + i * 0.36, 20.6, 8.4 + (i + 1) * 0.36, groundAt(19.9, 8.4 + i * 0.36) - 0.3, groundAt(19.9, 8.6 + (i + 1) * 0.36) + 0.03, M.flag);

  // --- parcheggio, box e cancello
  box(16.4, 12.6, 27.0, 18.9, groundAt(22, 16) - 0.3, groundAt(22, 16) + 0.03, M.flag);
  onGround(17.5, 13.0, 21.2, 17.5, 0, 2.5, M.wall); onGround(17.4, 12.9, 21.3, 17.6, 2.5, 2.62, M.dark);
  onGround(21.15, 13.6, 21.22, 16.9, 0.05, 2.1, M.stone);
  for (let k = 0; k < 2; k++) onGround(22.0 + k * 2.05, 19.0, 23.95 + k * 2.05, 19.08, 0, 1.6, M.dark);
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.75, 4.3), std(0x8e969c, 0.4)); body.position.y = 0.65;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.6, 2.3), std(0x2f3438, 0.3)); cab.position.set(0, 1.3, 0.2);
  car.add(body, cab); car.position.set(24.2, groundAt(24.2, 15.4), 15.4);
  add(car);

  // --- siepi di confine, parapetto e siepe bassa verso il lago
  parent = veg;
  const hedge = (ax: number, ay: number, bx: number, by: number, h: number, t = 0.9) => {
    const len = Math.hypot(bx - ax, by - ay), n = Math.ceil(len / 2.2);
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n, x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
      const m = new THREE.Mesh(new THREE.BoxGeometry(len / n + 0.05, h, t), M.hedge);
      m.rotation.y = -Math.atan2(by - ay, bx - ax);
      m.position.set(x, groundAt(x, y) + h / 2, y);
      add(m);
    }
  };
  hedge(-1.6, 14, -6.6, -28, 2.0); hedge(26.4, 11, 24.6, -27, 2.0);
  hedge(-7.0, -39.6, -0.6, -39.1, 0.9, 0.7); hedge(12.4, -38.0, 19.2, -37.4, 0.9, 0.7);
  hedge(0.4, 17.2, 15.5, 18.0, 2.4, 1.2);

  // --- alberi
  const tree = (x: number, y: number, h: number, rad: number, mat: THREE.Material, flat = 0.8) => {
    cyl(x, y, 0.22, 0.14, 0, h * 0.62, M.trunk, 10);
    blob(x, y, h * 0.72, rad, rad * flat, mat);
  };
  cyl(0.4, -15.5, 0.75, 0.05, 0.2, 9.5, M.cypress, 14); cyl(0.4, -15.5, 0.15, 0.15, 0, 0.3, M.trunk, 8); // cipresso
  cyl(15.4, 20.6 - 8, 0.6, 0.05, 0.2, 7.5, M.cypress, 14);
  tree(21, -27, 7, 3.0, M.pine, 0.42); // pino marittimo verso il lago
  tree(12.5, -22, 7.5, 2.6, M.tree); tree(21.5, -9, 8, 2.9, M.tree); tree(-3.5, 6, 6, 2.4, M.tree);
  tree(20.5, 2.2, 2.6, 1.4, M.maple, 0.7); tree(13.2, 9.6, 2.4, 1.3, M.maple, 0.7);
  tree(5, 12.2, 4.2, 1.9, M.canopy); tree(10, 13.4, 4.0, 1.8, M.canopy); // ulivi a monte
  blob(-4.5, -22, 0.9, 1.5, 1.1, M.hedge); blob(22.5, -19, 0.8, 1.3, 1.0, M.hedge); blob(6.5, -1.6, 0.5, 0.9, 0.7, M.hedge);

  parent = root;

  // --- arredi del giardino
  // tavolo tondo con panche e ombrellone
  const tx = -2.8, ty = -12.5;
  cyl(tx, ty, 0.95, 0.95, 0.7, 0.76, M.wood, 28); cyl(tx, ty, 0.04, 0.04, 0, 2.5, M.steel, 8);
  const bench = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.17, 6, 28), M.wood);
  bench.scale.set(1, 1, 0.35); bench.rotation.x = Math.PI / 2; bench.position.set(tx, groundAt(tx, ty) + 0.44, ty); add(bench);
  cyl(tx, ty, 1.9, 0.05, 2.25, 2.75, M.canopy, 8);
  // solarium: tre sdraio e ombrellone a braccio
  for (let k = 0; k < 3; k++) {
    const x = 10.6 + k * 1.15, y = -35.6;
    onGround(x, y, x + 0.7, y + 1.3, 0.28, 0.36, M.linen);
    const back = onGround(x, y + 1.25, x + 0.7, y + 1.9, 0.36, 0.44, M.linen); back.rotation.x = 0.55; back.position.y += 0.14;
    for (const dy of [0.15, 1.1]) onGround(x + 0.05, y + dy, x + 0.65, y + dy + 0.05, 0.04, 0.28, M.steel);
  }
  cyl(14.9, -34.2, 0.05, 0.05, 0, 2.7, M.steel, 8); onGround(12.3, -35.8, 15.1, -33.0, 2.55, 2.63, M.canopy);
  // barbecue in muratura
  onGround(17.1, -36.4, 18.1, -35.7, 0, 0.9, M.white); onGround(17.1, -36.4, 18.1, -36.3, 0.9, 1.35, M.white); onGround(17.2, -36.3, 18.0, -35.8, 0.9, 0.94, M.dark);
  // ping pong
  onGround(-4.8, -32.3, -2.06, -30.77, 0.72, 0.78, M.blue); onGround(-3.45, -32.38, -3.41, -30.7, 0.78, 0.93, M.dark);
  for (const [x, y] of [[-4.5, -32.1], [-2.4, -32.1], [-4.5, -31.0], [-2.4, -31.0]]) onGround(x, y, x + 0.05, y + 0.05, 0, 0.72, M.steel);

  return { veg };
}
