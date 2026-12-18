// Aree esterne di Villa Franca: lotto, prato fino al lago, darsena, spiaggetta, parcheggio e discesa
// dalla strada. Confini dalla "Planimetria generale" 1:500 della tavola di progetto; posizione di
// alberi, arredi e accessi da una foto aerea e dalle indicazioni del proprietario (indicative).
// Stesse coordinate del modello interno: X cresce verso sud, Y verso la strada; il lago è a Y negativo.
// Quota 0 = pavimento del piano primo; il piano terra e il giardino sono a circa -3,70.
import * as THREE from "three";

export const GROUND_FLOOR = -3.7;
const WATER = -6.25;
const BASE = -7.4;
const ROAD = -0.6; // la provinciale è circa 3 m sopra il giardino
const SEAWALL = -31.5; // fine del prato: oltre c'è la fascia a lago (darsena, solarium, spiaggetta)
const QUAY = -5.7;

/** Confine del lotto (semplificato a poligono convesso), in senso orario visto dall'alto. */
const LOT: [number, number][] = [[-0.9, 17.7], [-8.2, -40.5], [21.6, -41.4], [25.6, -31], [27.4, 19.3]];
/** Darsena privata, dal confine nord fino a metà della fascia a lago. */
const DOCK = { x0: -7.3, x1: 7.0, y0: -42.5, y1: -33 }; // larga fino al confine nord del prato
/** Spiaggetta all'estremo sud della fascia a lago, sul confine con la darsena del vicino. */
const BEACH = { x0: 18.0, x1: 23, y0: -43, y1: -36.6 };

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const inside = (r: { x0: number; x1: number; y0: number; y1: number }, x: number, y: number, edge: number) =>
  1 - clamp01(Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1)) / edge);

/** Quota del terreno: giardino quasi in piano alla quota della casa, lieve discesa verso il lago,
 *  gradone sulla fascia a lago, scarpata solo sul confine con la strada. */
export function groundAt(x: number, y: number): number {
  let h = GROUND_FLOOR - 0.1 - 1.25 * smooth((-y - 2) / 28);
  if (y > 15) h += (ROAD - GROUND_FLOOR) * smooth((y - 15.2) / 2.3);
  h += (QUAY - h) * smooth((SEAWALL + 0.25 - y) / 0.5);
  const kb = inside(BEACH, x, y, 0.8);
  if (kb > 0) h += (THREE.MathUtils.lerp(QUAY, -6.9, clamp01((BEACH.y1 - y) / 4.5)) - h) * smooth(kb);
  const kd = inside(DOCK, x, y, 0.35);
  if (kd > 0) h += (-7.1 - h) * smooth(kd);
  return h;
}

export interface SiteLabel { at: [number, number, number]; it: [string, string?]; en: [string, string?] }
export const SITE_LABELS: SiteLabel[] = [
  { at: [7.7, 3.0, 2.2], it: ["Villa Franca", "appartamento al piano primo"], en: ["Villa Franca", "first-floor apartment"] },
  { at: [2.6, -39.6, -4.6], it: ["Darsena privata"], en: ["Private boat dock"] },
  { at: [12.6, -35.2, -3.0], it: ["Solarium", "sdraio e ombrellone"], en: ["Sun deck", "loungers and parasol"] },
  { at: [20.6, -36.0, -3.9], it: ["Spiaggetta privata", "kayak e SUP"], en: ["Private beach", "kayaks and SUP"] },
  { at: [0.3, -27.6, -2.4], it: ["Pranzo all’aperto", "all’ombra degli alberi"], en: ["Outdoor dining", "in the shade of the trees"] },
  { at: [21.6, -22.4, -3.4], it: ["Ping pong"], en: ["Table tennis"] },
  { at: [13.5, -25.5, -4.4], it: ["Prato", "fino al lago"], en: ["Lawn", "down to the lake"] },
  { at: [13.9, -13.1, 6.2], it: ["Faggi rossi"], en: ["Copper beeches"] },
  { at: [22.6, 12.6, -1.6], it: ["Parcheggio", "alla quota della casa"], en: ["Parking", "level with the house"] },
  { at: [30.4, 13.5, -1.0], it: ["Discesa dalla strada", "fino al cancello"], en: ["Driveway from the road", "down to the gate"] },
  { at: [8, -46.5, -5.6], it: ["Lago di Como"], en: ["Lake Como"] },
];
/** Ingombro da inquadrare nella vista "giardino e lago". */
export const SITE_BOUNDS = new THREE.Box3(new THREE.Vector3(-8.5, -6.5, -50), new THREE.Vector3(32, 2.5, 25));

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function buildSite(root: THREE.Group) {
  const std = (color: number, rough = 0.95, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
  const M = {
    lawn: std(0x9bbb6a), earth: std(0xcfc6b6), stone: std(0xb7b1a6), flag: std(0xbdb5a8), wall: std(0xf6f2ea), white: std(0xfbfaf7, 0.7),
    yellow: std(0xe9b72f, 0.8), hedge: std(0x5f8a4b), tree: std(0x6f9a54), pine: std(0x4f7d4a), cypress: std(0x3f6a45), maple: std(0xb6473c), beech: std(0x6b2f3a),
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
  const X0 = -9, X1 = 28, Y0 = -43, Y1 = 20, STEP = 0.35;
  const nx = Math.round((X1 - X0) / STEP), ny = Math.round((Y1 - Y0) / STEP);
  const tg = new THREE.PlaneGeometry(X1 - X0, Y1 - Y0, nx, ny).rotateX(-Math.PI / 2).translate((X0 + X1) / 2, 0, (Y0 + Y1) / 2);
  const tp = tg.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(tp.count * 3);
  const grass = new THREE.Color(0x9bbb6a), sand = new THREE.Color(0xd8d0bf), quay = new THREE.Color(0xbdb5a8), c = new THREE.Color(), r = rng(11);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getZ(i);
    tp.setY(i, groundAt(x, y));
    c.copy(inside(BEACH, x, y, 0.8) > 0.2 ? sand : y < SEAWALL + 0.3 ? quay : grass).multiplyScalar(0.94 + r() * 0.1);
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

  // --- lago: specchio d'acqua oltre la sponda, dentro la darsena e davanti alla spiaggetta
  const lake = new THREE.Shape([new THREE.Vector2(-8.25, 40.4), new THREE.Vector2(21.65, 41.3), new THREE.Vector2(21.65, 50), new THREE.Vector2(-8.25, 50)]);
  const lg = new THREE.ExtrudeGeometry(lake, { depth: WATER - BASE, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, BASE, 0);
  add(new THREE.Mesh(lg, M.water), false, true);
  const inner = M.water.clone(); inner.clippingPlanes = planes;
  box(-8.5, -43, 26, SEAWALL - 1, BASE + 0.01, WATER, inner).castShadow = false;

  // --- muro di sponda fra prato e fascia a lago, con i gradini per scendere
  box(-7.6, SEAWALL - 0.2, 24.6, SEAWALL + 0.2, QUAY - 0.6, groundAt(10, SEAWALL + 1) + 0.05, M.stone);
  for (let i = 0; i < 4; i++) box(15.4, SEAWALL - 0.2 - (i + 1) * 0.3, 16.8, SEAWALL - 0.2 - i * 0.3, QUAY, QUAY + 0.68 - i * 0.17, M.flag);

  // --- darsena privata: bacino chiuso da muri, con la barca all'ormeggio
  const top = QUAY + 0.25, t = 0.45;
  box(DOCK.x0 - t, DOCK.y0, DOCK.x0, DOCK.y1 + t, BASE, top, M.stone); box(DOCK.x1, DOCK.y0, DOCK.x1 + t, DOCK.y1 + t, BASE, top, M.stone);
  box(DOCK.x0, DOCK.y1, DOCK.x1, DOCK.y1 + t, BASE, top, M.stone); box(DOCK.x0, DOCK.y0, DOCK.x0 + 6.5, DOCK.y0 + t, BASE, top, M.stone);
  box(DOCK.x1 + t, -41.2, DOCK.x1 + 1.6, -34, QUAY - 0.3, top - 0.1, M.white); // banchina chiara accanto al bacino
  // barca a vela all'ormeggio (non a disposizione degli ospiti)
  const boat = new THREE.Group();
  const bh = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 4.6, 6, 14), M.white); bh.scale.set(1, 0.5, 1); bh.rotation.x = Math.PI / 2;
  const deckB = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 4.2), M.wood); deckB.position.y = 0.42;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 7.5, 10), M.steel); mast.position.set(0, 4.2, -0.6);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8), M.linen); boom.rotation.x = Math.PI / 2; boom.position.set(0, 1.3, 0.8);
  boat.add(bh, deckB, mast, boom); boat.position.set(-0.4, WATER + 0.25, -37.2); boat.rotation.y = 0.12;
  add(boat);

  // --- solarium sulla fascia a lago: lastricato, tre sdraio, ombrellone a braccio, blocco e scaletta
  for (let k = 0; k < 3; k++) {
    const x = 10.6 + k * 1.15, y = -38.4;
    onGround(x, y, x + 0.7, y + 1.3, 0.28, 0.36, M.linen);
    const back = onGround(x, y + 1.25, x + 0.7, y + 1.9, 0.36, 0.44, M.linen); back.rotation.x = 0.55; back.position.y += 0.14;
    for (const dy of [0.15, 1.1]) onGround(x + 0.05, y + dy, x + 0.65, y + dy + 0.05, 0.04, 0.28, M.steel);
  }
  cyl(14.9, -36.6, 0.05, 0.05, 0, 2.7, M.steel, 8); onGround(12.3, -38.4, 15.1, -35.6, 2.55, 2.63, M.canopy);
  onGround(8.6, -40.6, 10.0, -39.9, 0, 0.7, M.white);
  for (const dx of [0, 0.45]) box(10.6 + dx, -40.95, 10.65 + dx, -40.9, WATER - 0.4, QUAY + 0.9, M.steel);
  // muretto bianco sul confine sud e, oltre, la spiaggetta con kayak e SUP
  onGround(17.4, -41.2, 17.8, -36.8, 0, 0.7, M.white);
  const hull = (x: number, y: number, mat: THREE.Material, rot: number, len = 1.7) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, len * 2 - 0.6, 6, 12), mat);
    m.scale.set(1, 0.45, 1); m.rotation.set(Math.PI / 2, 0, rot);
    m.position.set(x, groundAt(x, y) + 0.16, y);
    add(m);
  };
  hull(19.0, -38.0, M.red, 0.25); hull(20.0, -37.9, M.kayak, 0.1); hull(21.0, -37.8, M.white, -0.1, 1.5);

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

  // --- lastricati: attorno alla scala e nel cortile del parcheggio
  const paving = (x0: number, y0: number, x1: number, y1: number) => onGround(x0, y0, x1, y1, -0.2, 0.04, M.flag);
  paving(16.0, -1.5, 20.5, 8.2); paving(16.4, 4.6, 26.6, 14.6); paving(21.4, 14.6, 26.6, 18.0);

  // --- parcheggio alla quota della casa, box e cancello sul lato sud
  onGround(17.4, 12.2, 21.3, 15.0, 0, 2.5, M.wall); onGround(17.3, 12.1, 21.4, 15.1, 2.5, 2.62, M.dark);
  onGround(21.3, 12.5, 21.36, 14.7, 0.05, 2.1, M.stone);
  for (let k = 0; k < 2; k++) onGround(26.75, 5.2 + k * 1.75, 26.83, 6.9 + k * 1.75, 0, 1.7, M.dark);
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.75, 4.3), std(0x8e969c, 0.4)); body.position.y = 0.65;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.6, 2.3), std(0x2f3438, 0.3)); cab.position.set(0, 1.3, 0.2);
  car.add(body, cab); car.position.set(24.2, groundAt(24.2, 12), 12);
  add(car);

  // --- strada provinciale (più alta) e discesa che porta al cancello, fuori dal lotto
  const asphalt = std(0x8d8e90, 0.9), lane = std(0xa58d86, 0.95);
  box(-9, 19.7, 32.5, 25, BASE, ROAD, asphalt);
  for (let k = 0; k < 6; k++) box(27.4 + k * 0.6, 20.6, 27.75 + k * 0.6, 24.2, ROAD, ROAD + 0.015, M.white).castShadow = false; // strisce pedonali
  box(27.5, 3.6, 32.5, 19.7, BASE, groundAt(24, 6) - 0.02, M.earth);
  const y0 = 9.2, y1 = 19.7, dz = ROAD - (groundAt(24, 6) + 0.02), L = Math.hypot(y1 - y0, dz);
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, L), lane);
  ramp.position.set(30.2, (ROAD + groundAt(24, 6)) / 2 - 0.1, (y0 + y1) / 2); ramp.rotation.x = -Math.atan2(dz, y1 - y0);
  add(ramp);
  box(27.5, 3.6, 31.9, 9.3, groundAt(24, 6) - 0.2, groundAt(24, 6) + 0.02, lane);

  // --- siepi di confine e siepe bassa sul muro di sponda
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
  hedge(-1.7, 13.5, -6.3, -30.5, 2.0); hedge(26.4, 3.4, 24.9, -30.5, 2.0); hedge(26.6, 18.4, 26.3, 9.6, 2.0);
  hedge(8.2, SEAWALL + 0.6, 15.0, SEAWALL + 0.6, 0.8, 0.6); hedge(17.2, SEAWALL + 0.6, 24.2, SEAWALL + 0.6, 0.8, 0.6);
  hedge(0.2, 16.6, 26.4, 18.2, 1.6, 1.0);

  // --- alberi: i due faggi rossi fra la casa e il prato, gli alberi verdi sopra la darsena
  const tree = (x: number, y: number, h: number, rad: number, mat: THREE.Material, flat = 0.8) => {
    cyl(x, y, 0.3, 0.2, 0, h * 0.6, M.trunk, 10);
    blob(x, y, h * 0.68, rad, rad * flat, mat);
  };
  tree(22.4, -3.7, 12, 5.6, M.beech, 0.85); tree(13.9, -13.1, 12.5, 6.0, M.beech, 0.85);
  tree(-3.6, -23.4, 8, 3.6, M.pine, 0.6); tree(1.2, -18.4, 7, 2.8, M.tree); tree(-2.4, -29.6, 6.5, 2.6, M.tree);
  cyl(-4.2, -12.5, 0.75, 0.05, 0.2, 9.5, M.cypress, 14); cyl(-4.2, -12.5, 0.15, 0.15, 0, 0.3, M.trunk, 8);
  tree(3, 15.4, 7, 3.0, M.tree); tree(11, 15.6, 6, 2.6, M.tree);
  blob(6.5, -1.6, 0.5, 0.9, 0.7, M.hedge); blob(-5, -5, 0.9, 1.4, 1.0, M.hedge);
  parent = root;

  // --- arredi del giardino
  // tavolo tondo con panche e ombrellone, all'ombra degli alberi sopra la darsena
  const tx = 0.3, ty = -27.6;
  cyl(tx, ty, 0.95, 0.95, 0.7, 0.76, M.wood, 28); cyl(tx, ty, 0.04, 0.04, 0, 2.5, M.steel, 8);
  const bench = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.17, 6, 28), M.wood);
  bench.scale.set(1, 1, 0.35); bench.rotation.x = Math.PI / 2; bench.position.set(tx, groundAt(tx, ty) + 0.44, ty); add(bench);
  cyl(tx, ty, 1.9, 0.05, 2.25, 2.75, M.canopy, 8);
  // barbecue in muratura, sul prato accanto alla zona pranzo, appena sopra la darsena
  onGround(3.9, -30.6, 4.9, -29.9, 0, 0.9, M.white); onGround(3.9, -30.6, 4.9, -30.5, 0.9, 1.35, M.white); onGround(4.0, -30.5, 4.8, -30.0, 0.9, 0.94, M.dark);
  // ping pong, sul lato sud del prato, sulle pietre davanti al faggio
  onGround(20.0, -24.1, 23.4, -21.1, -0.2, 0.04, M.flag);
  onGround(20.3, -23.3, 23.04, -21.77, 0.72, 0.78, M.blue); onGround(21.65, -23.38, 21.69, -21.7, 0.78, 0.93, M.dark);
  for (const [x, y] of [[20.6, -23.1], [22.7, -23.1], [20.6, -22.0], [22.7, -22.0]]) onGround(x, y, x + 0.05, y + 0.05, 0, 0.72, M.steel);

  return { veg };
}
