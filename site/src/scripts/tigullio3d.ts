// Modello 3D di Casa Tigullio (via Tigullio 9, quinto piano), ricostruito dalla planimetria catastale
// in scala 1:100 e arredato come nelle foto dell'annuncio. Unità: metri.
// Pianta: X verso destra, Y verso il basso della planimetria; il poggiolo e la collina di Nozarego
// sono in alto (Y piccolo), il terrazzo in basso. Le quote sono lette dal disegno, non rilevate.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Viewer } from "./villa3d";
import { buildContext, hillAt } from "./tigullio3d-site";

export type Lang = "it" | "en";
export type ViewName = "home" | "top" | "beds" | "terrace" | "hill";

// Altezza reale 2,99 m: i muri sono sezionati a 1,35 m, come in un plastico.
const CUT = 1.35;
const TALL = 1.7;
const WEST = -7; // fin dove si disegna il resto del palazzo (altra unità immobiliare)

type Rect = [number, number, number, number]; // x0, y0, x1, y1
interface Opening { a: number; b: number; kind: "gap" | "window" | "glassdoor"; sill?: number }
/** `ext`: faccia rivolta all'esterno (indice della faccia del parallelepipedo), tinta come la facciata. */
interface Wall { r: Rect; o?: Opening[]; ext?: 0 | 4 | 5 }

const WALLS: Wall[] = [
  // perimetro: lato poggiolo, testata, risega del ripostiglio, lato terrazzo
  { r: [1.0, 1.24, 14.89, 1.58], ext: 5, o: [
    { a: 2.05, b: 3.5, kind: "window", sill: 0.9 },
    { a: 4.1, b: 5.54, kind: "glassdoor" }, // portafinestra della cucina sul poggiolo
    { a: 7.62, b: 9.0, kind: "window", sill: 1.1 },
    { a: 9.9, b: 10.69, kind: "window", sill: 1.1 },
    { a: 11.55, b: 13.0, kind: "window", sill: 0.9 },
  ] },
  { r: [14.53, 1.58, 14.89, 6.42], ext: 0 },
  { r: [13.9, 6.05, 14.53, 6.42], ext: 4 },
  { r: [13.54, 6.05, 13.9, 8.28], ext: 0 },
  { r: [2.85, 7.92, 13.54, 8.28], ext: 4, o: [
    { a: 4.47, b: 5.92, kind: "glassdoor" },
    { a: 7.95, b: 9.37, kind: "glassdoor" },
    { a: 11.55, b: 13.0, kind: "glassdoor" },
  ] },
  // confine con l'altra unità
  { r: [2.85, 5.4, 3.05, 7.92] },
  { r: [0.75, 5.4, 2.85, 5.6] },
  { r: [0.75, 4.3, 0.95, 5.4] },
  // tramezzi
  { r: [7.18, 1.58, 7.29, 3.63] },
  { r: [9.05, 1.58, 9.2, 3.63] },
  { r: [10.89, 1.58, 10.98, 4.84], o: [{ a: 3.83, b: 4.62, kind: "gap" }] },
  { r: [6.22, 3.63, 10.89, 3.73], o: [{ a: 8.03, b: 8.64, kind: "gap" }, { a: 9.53, b: 10.16, kind: "gap" }] },
  { r: [6.22, 4.72, 10.89, 4.84], o: [{ a: 7.96, b: 8.74, kind: "gap" }, { a: 10.04, b: 10.82, kind: "gap" }] },
  { r: [10.98, 4.75, 14.53, 4.84] },
  { r: [6.22, 4.84, 6.53, 7.92] },
  { r: [10.87, 4.84, 10.98, 6.1] },
  { r: [13.54, 4.84, 13.64, 6.05], o: [{ a: 5.2, b: 5.98, kind: "gap" }] },
];

// Pavimenti: marmo verde in soggiorno, disimpegno e camere; gres chiaro in cucina e nei bagni.
const LIVING: [number, number][] = [[1.08, 1.58], [6.22, 1.58], [6.22, 7.92], [3.05, 7.92], [3.05, 5.4], [0.95, 5.4], [0.95, 4.3], [0.36, 3.6]];
const MARBLE: Rect[] = [[6.22, 3.63, 10.98, 4.84], [6.53, 4.84, 9.45, 7.92], [9.91, 4.84, 13.54, 7.92], [10.98, 1.58, 14.53, 4.75], [13.54, 4.84, 14.53, 6.05]];
const TILES: Rect[] = [[3.75, 1.58, 7.18, 3.63], [7.29, 1.58, 9.05, 3.63], [9.2, 1.58, 10.89, 3.63]];
const TERRACE: Rect = [2.98, 8.28, 13.87, 10.28];
const POGGIOLO: [number, number][] = [[1.08, 1.24], [6.55, 1.24], [6.55, 0.05], [1.85, 0.05]];

export interface Label { at: [number, number, number]; kind: "bed" | "bath" | "room" | "out"; views: ViewName[]; it: [string, string?]; en: [string, string?] }
const IN: ViewName[] = ["home", "top", "beds"], OUT: ViewName[] = ["home", "top", "beds", "terrace", "hill"];
export const LABELS: Label[] = [
  { at: [7.95, 6.4, 1.6], kind: "bed", views: IN, it: ["Camera 1", "letto matrimoniale · terrazzo"], en: ["Bedroom 1", "double bed · terrace"] },
  { at: [12.0, 6.7, 1.6], kind: "bed", views: IN, it: ["Camera 2", "letto matrimoniale · terrazzo"], en: ["Bedroom 2", "double bed · terrace"] },
  { at: [12.9, 3.1, 1.6], kind: "bed", views: IN, it: ["Camera 3", "2 letti singoli"], en: ["Bedroom 3", "2 single beds"] },
  { at: [8.15, 2.8, 1.3], kind: "bath", views: IN, it: ["Bagno 1", "doccia"], en: ["Bathroom 1", "shower"] },
  { at: [10.0, 2.8, 1.3], kind: "bath", views: IN, it: ["Bagno 2", "vasca"], en: ["Bathroom 2", "bathtub"] },
  { at: [4.65, 6.3, 1.4], kind: "room", views: IN, it: ["Soggiorno", "divano e TV"], en: ["Living room", "sofa and TV"] },
  { at: [2.4, 3.15, 1.4], kind: "room", views: IN, it: ["Pranzo", "tavolo per 4"], en: ["Dining", "table for 4"] },
  { at: [5.75, 2.2, 1.5], kind: "room", views: IN, it: ["Cucina", "a vista, con penisola"], en: ["Kitchen", "open plan, with peninsula"] },
  { at: [9.0, 9.35, 0.9], kind: "room", views: OUT, it: ["Terrazzo", "pergola, pranzo per 6, sdraio"], en: ["Terrace", "pergola, dining for 6, loungers"] },
  { at: [3.2, 0.55, 1.2], kind: "room", views: IN, it: ["Poggiolo", "dalla cucina · vista collina"], en: ["Balcony", "off the kitchen · hill view"] },
  { at: [-0.5, 2.6, 0.9], kind: "out", views: IN, it: ["Ingresso"], en: ["Entrance"] },
  { at: [8, -108, hillAt(8, -108) + 9], kind: "room", views: ["home", "hill"], it: ["Collina di Nozarego"], en: ["Nozarego hill"] },
  { at: [7.5, 5, 2.4], kind: "room", views: ["hill", "terrace"], it: ["Casa Tigullio", "quinto piano"], en: ["Casa Tigullio", "fifth floor"] },
];

const C = {
  wall: 0xf7f4ee, facade: 0xf1d0b5, cap: 0x4a4641, plinth: 0xe8e2d8, white: 0xfbfaf7, cream: 0xefe9dc, linen: 0xf4f1ea, runner: 0xd9c3a3,
  sofa: 0xb7b2a8, yellow: 0xe2c35c, peach: 0xd9a47c, wood: 0x8a4a2b, woodDark: 0x6a3a24, ochre: 0xc79a3c, counter: 0xe9e3d7, tile: 0xe7e0d3,
  dark: 0x2b2a28, anthracite: 0x3a3d42, steel: 0xc9ccce, glass: 0xa9cfe0, frame: 0xffffff, water: 0xbfe0ea, stone: 0xb9b3a8,
  terracotta: 0xc8744d, leaf: 0x6f9a54, leafDark: 0x4f7d4a, trellis: 0x2f6a4c, red: 0xc8372f, fabric: 0x9aa0a6,
};

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D) => void, metres: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// Generatore deterministico: le venature sono uguali a ogni caricamento.
function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

function greenMarbleTex() { // verde Alpi: fondo verde scuro, macchie e venature chiare; 1 ripetizione = 2,4 m
  return canvasTex(512, (g) => {
    const r = rng(9);
    g.fillStyle = "#234a3f"; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(${20 + r() * 40},${70 + r() * 60},${60 + r() * 40},${0.25 + r() * 0.3})`;
      g.beginPath(); g.ellipse(r() * 512, r() * 512, 20 + r() * 60, 8 + r() * 26, r() * 3.14, 0, 6.3); g.fill();
    }
    g.lineCap = "round";
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(${210 + r() * 40},${235 + r() * 20},${220 + r() * 30},${0.12 + r() * 0.5})`;
      g.lineWidth = 0.5 + r() * 2.2;
      let x = r() * 512, y = r() * 512;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (r() - 0.4) * 80; y += (r() - 0.5) * 80; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = "rgba(10,30,25,0.5)"; g.lineWidth = 1.5;
    for (const [x, y] of [[0, 0], [256, 0], [0, 256], [256, 256]]) g.strokeRect(x, y, 256, 256);
  }, 2.4);
}
function cottoTex() { // piastrelle in cotto da 20 cm; 1 ripetizione = 0,8 m
  return canvasTex(256, (g) => {
    const r = rng(4);
    g.fillStyle = "#d9b9a2"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = `hsl(${17 + r() * 5} ${50 + r() * 8}% ${53 + r() * 7}%)`;
      g.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61);
    }
  }, 0.8);
}

export function mountTigullio(stage: HTMLElement, lang: Lang): Viewer<ViewName> {
  const canvas = document.createElement("canvas");
  stage.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  const root = new THREE.Group(); // coordinate di pianta: (X, quota, Y)
  scene.add(root);

  const std = (color: number, rough = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra });
  const M = {
    wall: std(C.wall, 0.95), facade: std(C.facade, 0.95), cap: std(C.cap, 0.9), plinth: std(C.plinth, 1),
    marble: std(0xffffff, 0.3, { map: greenMarbleTex() }), cotto: std(0xffffff, 0.8, { map: cottoTex() }), tile: std(C.tile, 0.6),
    white: std(C.white, 0.6), cream: std(C.cream, 0.7), linen: std(C.linen, 0.95), runner: std(C.runner, 0.95), sofa: std(C.sofa, 0.95),
    yellow: std(C.yellow, 0.95), peach: std(C.peach, 0.95), wood: std(C.wood, 0.5), woodDark: std(C.woodDark, 0.5), ochre: std(C.ochre, 0.9),
    counter: std(C.counter, 0.5), dark: std(C.dark, 0.5), anthracite: std(C.anthracite, 0.7), steel: std(C.steel, 0.3, { metalness: 0.6 }),
    frame: std(C.frame, 0.6), rail: std(0xffffff, 0.5), water: std(C.water, 0.2), stone: std(C.stone, 0.95), terracotta: std(C.terracotta, 0.9),
    leaf: std(C.leaf, 1), leafDark: std(C.leafDark, 1), trellis: std(C.trellis, 0.9), red: std(C.red, 0.5), fabric: std(C.fabric, 0.9),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
  };

  const add = <T extends THREE.Object3D>(m: T, cast = true, receive = true) => { m.castShadow = cast; m.receiveShadow = receive; root.add(m); return m; };
  /** Parallelepipedo da (x0,y0) a (x1,y1) in pianta, fra le quote z0 e z1. */
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: THREE.Material | THREE.Material[], round = 0) => {
    const w = x1 - x0, d = y1 - y0, h = z1 - z0;
    const g = round > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2, d / 2, h / 2)) : new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x0 + w / 2, z0 + h / 2, y0 + d / 2);
    return add(m, mat !== M.glass, true);
  };
  /** Parallelepipedo lungo il segmento A-B (muri e ringhiere obliqui), spesso `t`. */
  const beam = (ax: number, ay: number, bx: number, by: number, t: number, z0: number, z1: number, mat: THREE.Material | THREE.Material[]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(bx - ax, by - ay), z1 - z0, t), mat);
    m.position.set((ax + bx) / 2, (z0 + z1) / 2, (ay + by) / 2);
    m.rotation.y = -Math.atan2(by - ay, bx - ax);
    return add(m);
  };
  /** Prisma a base poligonale (vertici in pianta) fra le quote z0 e z1. */
  const prism = (pts: [number, number][], z0: number, z1: number, mat: THREE.Material | THREE.Material[]) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, -y))), { depth: z1 - z0, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.y = z0;
    return add(m, false, true);
  };
  const disc = (x: number, y: number, r: number, z0: number, z1: number, mat: THREE.Material, r1 = r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r, z1 - z0, 32), mat);
    m.position.set(x, (z0 + z1) / 2, y);
    return add(m);
  };
  const blob = (x: number, y: number, z: number, rx: number, rz: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), mat);
    m.scale.set(rx, rz, rx);
    m.position.set(x, z, y);
    return add(m);
  };

  // --- palazzo, edifici vicini e collina
  const site = buildContext(root, WEST);

  // --- pavimenti
  prism(LIVING, -0.012, 0, M.marble);
  for (const r of MARBLE) floor(r, M.marble, 0);
  for (const r of TILES) floor(r, M.tile, 0.004);
  function floor(r: Rect, mat: THREE.Material, z: number) {
    const g = new THREE.PlaneGeometry(r[2] - r[0], r[3] - r[1]).rotateX(-Math.PI / 2);
    const uv = g.attributes.uv as THREE.BufferAttribute; // UV in metri, così la trama non si deforma
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) + (r[0] + r[2]) / 2, p.getZ(i) + (r[1] + r[3]) / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.set((r[0] + r[2]) / 2, z, (r[1] + r[3]) / 2);
    add(m, false, true);
  }
  box(2.85, 6.42, 13.9, 8.28, -0.27, -0.02, M.wall); // solaio sotto le camere, sopra l'arretramento dell'attico

  // --- muri con aperture
  /** Tratto di muro fino al piano di sezione (sommità scura) o fino a `top` (parapetto di finestra). */
  const wallPiece = (r: Rect, top: number | null, ext?: number) => {
    const mats: THREE.Material[] = Array(6).fill(M.wall);
    if (top === null) mats[2] = M.cap;
    if (ext !== undefined) mats[ext] = M.facade;
    return box(r[0], r[1], r[2], r[3], 0, top ?? CUT, mats);
  };
  for (const w of WALLS) {
    const horiz = w.r[2] - w.r[0] >= w.r[3] - w.r[1];
    const [s, e] = horiz ? [w.r[0], w.r[2]] : [w.r[1], w.r[3]];
    const sub = (a: number, b: number): Rect => (horiz ? [a, w.r[1], b, w.r[3]] : [w.r[0], a, w.r[2], b]);
    let cur = s;
    for (const o of [...(w.o ?? [])].sort((p, q) => p.a - q.a)) {
      if (o.a > cur) wallPiece(sub(cur, o.a), null, w.ext);
      const r = sub(o.a, o.b);
      if (o.kind !== "gap") {
        const sill = o.sill ?? 0;
        if (sill > 0) wallPiece(r, sill, w.ext);
        const mid = (r[1] + r[3]) / 2; // le aperture vetrate sono tutte su muri orizzontali in pianta
        const pane = (a: number, b: number, z0: number, z1: number, m: THREE.Material, t: number) => box(a, mid - t, b, mid + t, z0, z1, m);
        pane(o.a, o.b, sill, CUT, M.glass, 0.012);
        pane(o.a, o.b, sill, sill + 0.06, M.frame, 0.035);
        const n = Math.max(1, Math.round((o.b - o.a) / 0.75));
        for (let i = 0; i <= n; i++) {
          const x = o.a + ((o.b - o.a) * i) / n;
          pane(Math.max(o.a, x - 0.03), Math.min(o.b, x + 0.03), sill, CUT, M.frame, 0.035);
        }
      }
      cur = o.b;
    }
    if (cur < e) wallPiece(sub(cur, e), null, w.ext);
  }
  // Parete obliqua verso il pianerottolo, con la porta d'ingresso in legno.
  const obl = [M.wall, M.wall, M.cap, M.wall, M.wall, M.wall];
  const A: [number, number] = [1.02, 1.3], B: [number, number] = [0.21, 3.55];
  const on = (t: number): [number, number] => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
  beam(...A, ...on(0.56), 0.3, 0, CUT, obl);
  beam(...on(0.56), ...on(0.94), 0.07, 0, CUT, M.wood);
  beam(...on(0.94), ...B, 0.3, 0, CUT, obl);
  beam(0.21, 3.55, 0.82, 4.36, 0.3, 0, CUT, obl);

  // --- il resto del piano (altra unità): volume pieno, senza interni
  prism([[WEST, 1.24], [1.0, 1.24], [0.07, 3.6], [0.72, 4.4], [0.75, 5.6], [2.85, 5.6], [2.85, 8.28], [WEST, 8.28]], -0.02, CUT - 0.004, M.plinth).castShadow = true;
  box(WEST, 8.28, 2.95, 10.28, -0.27, -0.05, M.stone);

  // --- ringhiere bianche a bacchette, come nelle foto
  const bars: [number, number][] = [];
  const railing = (ax: number, ay: number, bx: number, by: number) => {
    const len = Math.hypot(bx - ax, by - ay), n = Math.round(len / 0.12);
    beam(ax, ay, bx, by, 0.045, 0.96, 1.0, M.rail); beam(ax, ay, bx, by, 0.03, 0.04, 0.07, M.rail);
    for (let i = 0; i <= n; i++) bars.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
  };

  // --- poggiolo sul lato della collina
  prism(POGGIOLO, -0.22, -0.03, M.cotto).castShadow = true;
  railing(1.87, 0.07, 6.53, 0.07); railing(6.53, 0.07, 6.53, 1.24); railing(1.1, 1.22, 1.87, 0.07);
  planter(5.6, 0.2, 0.7, 0.32, 0.45);

  // --- terrazzo: cotto, canale di gronda tutt'intorno, pergola con il tavolo, sdraio e vasi
  const deck = box(TERRACE[0], TERRACE[1], TERRACE[2], TERRACE[3], -0.27, -0.03, M.cotto);
  const duv = deck.geometry.attributes.uv as THREE.BufferAttribute, dp = deck.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < duv.count; i++) duv.setXY(i, dp.getX(i), dp.getZ(i));
  box(2.98, 11.02, 14.74, 11.17, -0.27, -0.12, M.stone); box(14.59, 6.42, 14.74, 11.02, -0.27, -0.12, M.stone); // bordo del canale di gronda
  railing(3.02, 10.25, 13.84, 10.25); railing(13.84, 10.25, 13.84, 8.3);
  // divisorio con il terrazzo vicino: grigliato verde coperto dal rampicante
  box(2.96, 8.28, 3.02, 10.28, -0.03, 1.9, M.trellis);
  const rv = rng(17);
  for (let i = 0; i < 16; i++) blob(3.08, 8.45 + rv() * 1.7, 0.3 + rv() * 1.6, 0.16 + rv() * 0.14, 0.2 + rv() * 0.15, i % 3 ? M.leaf : M.leafDark);
  // pergola in metallo sopra la zona pranzo
  for (const [x, y] of [[3.2, 10.2], [6.5, 10.2], [3.2, 8.36], [6.5, 8.36]]) box(x - 0.025, y - 0.025, x + 0.025, y + 0.025, -0.03, 2.3, M.steel);
  for (const x of [3.2, 4.3, 5.4, 6.5]) box(x - 0.02, 8.36, x + 0.02, 10.2, 2.3, 2.35, M.steel);
  box(3.2, 10.18, 6.5, 10.22, 2.26, 2.3, M.steel); box(3.2, 8.34, 6.5, 8.38, 2.26, 2.3, M.steel);
  // tavolo antracite con sei sedie
  box(3.85, 8.85, 5.65, 9.75, 0.7, 0.74, M.anthracite);
  for (const [x, y] of [[3.88, 8.88], [5.56, 8.88], [3.88, 9.66], [5.56, 9.66]]) box(x, y, x + 0.06, y + 0.06, -0.03, 0.7, M.anthracite);
  for (const x of [4.05, 4.55, 5.05]) { chair(x, 8.42, "n", M.anthracite); chair(x, 9.74, "s", M.anthracite); }
  disc(4.75, 9.3, 0.09, 0.74, 0.86, M.leaf, 0.12);
  // sdraio davanti alle camere
  lounger(9.9, 8.75); lounger(9.9, 9.5);
  function lounger(x: number, y: number) {
    box(x, y, x + 1.2, y + 0.58, 0.24, 0.29, M.fabric, 0.02);
    box(x + 1.12, y, x + 1.75, y + 0.58, 0.3, 0.35, M.fabric, 0.02).rotation.z = 0.6;
    for (const dx of [0.12, 1.05]) box(x + dx, y + 0.03, x + dx + 0.04, y + 0.55, -0.03, 0.24, M.dark);
  }
  // vasi in cotto lungo la ringhiera
  planter(6.9, 9.82, 0.9, 0.36, 1.2); planter(8.3, 9.82, 0.9, 0.36, 0.8); planter(11.9, 9.82, 0.9, 0.36, 1.0); planter(13.25, 8.45, 0.5, 0.5, 1.5);
  disc(7.9, 8.62, 0.2, -0.03, 0.34, M.terracotta, 0.26); blob(7.9, 8.62, 0.62, 0.3, 0.34, M.leaf);
  function planter(x: number, y: number, w: number, d: number, h: number) {
    box(x, y, x + w, y + d, -0.03, 0.36, M.terracotta, 0.02);
    const n = Math.max(1, Math.round(w / 0.42));
    for (let i = 0; i < n; i++) blob(x + ((i + 0.5) * w) / n, y + d / 2, 0.36 + h * 0.3, 0.17 + h * 0.07, h * 0.32, i % 2 ? M.leafDark : M.leaf);
  }
  const fence = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.9, 0.014), M.rail, bars.length);
  bars.forEach(([x, y], i) => fence.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.51, y)));
  add(fence, true, false);

  // --- arredi
  function bed(x0: number, y0: number, x1: number, y1: number, head: "n" | "s" | "e" | "w", pillows: 1 | 2) {
    box(x0, y0, x1, y1, 0.04, 0.3, M.cream, 0.03);
    box(x0 + 0.03, y0 + 0.03, x1 - 0.03, y1 - 0.03, 0.3, 0.52, M.linen, 0.07);
    const alongY = head === "n" || head === "s";
    const len = alongY ? y1 - y0 : x1 - x0;
    const at = (t0: number, t1: number, u0: number, u1: number, z0: number, z1: number, m: THREE.Material, rd: number) => {
      // t = lungo il letto a partire dalla testata, u = di traverso (0..1)
      const f = (t: number) => (head === "n" ? y0 + t : head === "s" ? y1 - t : head === "w" ? x0 + t : x1 - t);
      const [a, b] = [f(t0), f(t1)].sort((p, q) => p - q);
      const [w0, w1] = alongY ? [x0, x1] : [y0, y1];
      const c0 = w0 + (w1 - w0) * u0, c1 = w0 + (w1 - w0) * u1;
      return alongY ? box(c0, a, c1, b, z0, z1, m, rd) : box(a, c0, b, c1, z0, z1, m, rd);
    };
    at(-0.02, 0.06, -0.04, 1.04, 0.04, 0.95, M.cream, 0.02); // testata
    if (pillows === 1) at(0.14, 0.5, 0.14, 0.86, 0.5, 0.64, M.white, 0.06);
    else { at(0.14, 0.5, 0.06, 0.47, 0.5, 0.64, M.white, 0.06); at(0.14, 0.5, 0.53, 0.94, 0.5, 0.64, M.white, 0.06); }
    at(len * 0.64, len * 0.9, -0.01, 1.01, 0.3, 0.545, M.runner, 0.04); // runner beige ai piedi: segnala i letti
  }
  function chair(x: number, y: number, back: "n" | "s" | "e" | "w", mat: THREE.Material, seat: THREE.Material = mat) {
    const s = 0.44;
    box(x, y, x + s, y + s, 0.4, 0.46, seat, 0.02);
    for (const [dx, dy] of [[0.02, 0.02], [s - 0.06, 0.02], [0.02, s - 0.06], [s - 0.06, s - 0.06]]) box(x + dx, y + dy, x + dx + 0.04, y + dy + 0.04, 0, 0.4, mat);
    if (back === "n") box(x, y, x + s, y + 0.05, 0.46, 0.92, mat, 0.02);
    if (back === "s") box(x, y + s - 0.05, x + s, y + s, 0.46, 0.92, mat, 0.02);
    if (back === "w") box(x, y, x + 0.05, y + s, 0.46, 0.92, mat, 0.02);
    if (back === "e") box(x + s - 0.05, y, x + s, y + s, 0.46, 0.92, mat, 0.02);
  }
  /** Divano o poltrona: seduta imbottita, schienale sul lato `back`, braccioli in `arm`. */
  function sofa(x0: number, y0: number, x1: number, y1: number, back: "n" | "s" | "e" | "w", mat: THREE.Material, arm: THREE.Material = mat) {
    box(x0, y0, x1, y1, 0.06, 0.42, mat, 0.06);
    const t = arm === mat ? 0.2 : 0.07, tb = 0.2, zb = 0.82, za = 0.6;
    if (back === "s") box(x0, y1 - tb, x1, y1, 0.06, zb, mat, 0.07);
    if (back === "n") box(x0, y0, x1, y0 + tb, 0.06, zb, mat, 0.07);
    if (back === "e") box(x1 - tb, y0, x1, y1, 0.06, zb, mat, 0.07);
    if (back === "w") box(x0, y0, x0 + tb, y1, 0.06, zb, mat, 0.07);
    if (back === "n" || back === "s") { box(x0, y0, x0 + t, y1, 0.06, za, arm, 0.03); box(x1 - t, y0, x1, y1, 0.06, za, arm, 0.03); }
    else { box(x0, y0, x1, y0 + t, 0.06, za, arm, 0.03); box(x0, y1 - t, x1, y1, 0.06, za, arm, 0.03); }
  }
  const lamp = (x: number, y: number, z: number) => { disc(x, y, 0.03, z, z + 0.42, M.woodDark); disc(x, y, 0.2, z + 0.42, z + 0.72, M.cream, 0.15); };

  // Soggiorno: divano grigio sulla parete di confine, poltrone, TV e termosifone con mensola in marmo.
  sofa(3.1, 5.75, 4.02, 7.7, "w", M.sofa);
  lamp(3.32, 5.56, 0.9); disc(3.32, 5.56, 0.025, 0, 0.9, M.woodDark);
  sofa(5.0, 5.25, 5.75, 5.95, "e", M.yellow, M.wood);
  box(6.08, 5.0, 6.22, 6.15, 0.12, 0.82, M.white); box(6.0, 4.95, 6.22, 6.2, 0.82, 0.86, M.marble);
  box(5.8, 6.4, 6.2, 7.3, 0, 0.45, M.woodDark); box(6.06, 6.45, 6.1, 7.25, 0.5, 1.05, M.dark);
  sofa(5.3, 7.2, 5.95, 7.85, "s", M.peach, M.wood);
  box(1.35, 5.02, 2.45, 5.4, 0, 0.82, M.wood, 0.02); lamp(1.6, 5.2, 0.82); // consolle con specchiera
  // Scrittoio antico a vetrina, sulla parete obliqua accanto all'ingresso.
  const bureau = new THREE.Mesh(new THREE.BoxGeometry(1.15, TALL, 0.5), M.wood);
  bureau.position.set(1.07, TALL / 2, 2.36); bureau.rotation.y = -Math.atan2(B[1] - A[1], B[0] - A[0]);
  add(bureau);
  // Pranzo: tavolo tondo in mogano con quattro sedie, davanti alla finestra sulla collina.
  disc(2.5, 2.9, 0.56, 0.72, 0.76, M.wood); disc(2.5, 2.9, 0.09, 0.05, 0.72, M.woodDark); disc(2.5, 2.9, 0.32, 0, 0.05, M.woodDark);
  chair(2.28, 1.92, "n", M.wood, M.ochre); chair(2.28, 3.44, "s", M.wood, M.ochre); chair(1.54, 2.68, "w", M.wood, M.ochre); chair(3.02, 2.68, "e", M.wood, M.ochre);
  disc(2.5, 2.9, 0.12, 0.76, 0.8, M.leafDark);
  // Cucina a vista: penisola a L (lato lungo dal muro delle finestre, ritorno verso la parete di fondo) che lascia
  // libera la portafinestra sul poggiolo; basi con piano cottura e lavello sulla parete di fondo.
  const base = (x0: number, y0: number, x1: number, y1: number) => { box(x0, y0, x1, y1, 0, 0.88, M.white); box(x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02, 0.88, 0.92, M.counter); };
  base(3.75, 1.6, 4.4, 3.55); base(4.4, 2.93, 5.6, 3.55); base(6.55, 1.6, 7.18, 3.61);
  box(6.65, 1.85, 7.1, 2.45, 0.92, 0.928, M.dark); box(6.68, 2.8, 7.1, 3.3, 0.92, 0.928, M.steel);
  box(3.98, 1.72, 4.16, 1.98, 0.92, 1.16, M.red); // la macchina del caffè
  // Disimpegno: cassettone.
  box(6.7, 4.4, 7.6, 4.72, 0, 0.8, M.woodDark, 0.02);

  // Camera 1: matrimoniale, armadio a muro, portafinestra sul terrazzo.
  bed(6.56, 5.7, 8.56, 7.3, "w", 2);
  box(6.56, 5.3, 6.92, 5.65, 0.3, 0.42, M.cream); box(6.56, 7.35, 6.92, 7.7, 0.3, 0.42, M.cream);
  box(9.45, 4.84, 9.91, 7.92, 0, TALL, M.cream); // armadi a muro fra le due camere
  // Camera 2: matrimoniale, scrittoio, ripostiglio.
  bed(11.35, 4.9, 12.95, 6.9, "n", 2);
  box(11.0, 4.9, 11.32, 5.25, 0.3, 0.42, M.cream); box(12.98, 4.9, 13.3, 5.25, 0.3, 0.42, M.cream);
  box(9.93, 6.7, 10.45, 7.7, 0.7, 0.75, M.cream); box(9.93, 6.7, 9.97, 7.7, 0, 0.7, M.cream); box(9.93, 7.66, 10.45, 7.7, 0, 0.7, M.cream);
  chair(10.5, 6.98, "e", M.wood, M.ochre);
  // Camera 3: due letti singoli con le testate sulla parete di fondo, armadio.
  bed(12.5, 1.75, 14.5, 2.65, "e", 1); bed(12.5, 3.6, 14.5, 4.5, "e", 1);
  box(14.13, 2.72, 14.5, 3.07, 0.3, 0.42, M.cream); box(14.13, 3.18, 14.5, 3.53, 0.3, 0.42, M.cream);
  box(11.0, 1.62, 11.58, 3.6, 0, TALL, M.white);

  // Bagno 1 (accanto alla cucina): doccia in cristallo nell'angolo verso il disimpegno, colonna lavanderia,
  // sanitari e mobile lavabo sulla parete opposta. Disposizione dallo schizzo dei lavori e dalle foto.
  box(7.31, 2.7, 8.0, 3.61, 0, 0.06, M.white);
  box(7.98, 2.7, 8.0, 3.61, 0.06, TALL, M.glass); box(7.31, 2.7, 8.0, 2.72, 0.06, TALL, M.glass);
  box(7.31, 2.06, 7.91, 2.66, 0, 0.86, M.white, 0.03); box(7.31, 1.62, 7.75, 2.02, 0, 0.86, M.white, 0.02);
  toilet(9.05, 1.95, "e"); bidet(9.05, 2.45, "e");
  vanity(8.56, 2.95, 9.05, 3.6);
  // Bagno 2 (accanto alla camera 3): vasca sotto la finestra, bidet a sinistra, WC e mobile lavabo a destra.
  box(9.22, 1.6, 10.87, 2.32, 0, 0.56, M.white, 0.04); box(9.29, 1.67, 10.8, 2.25, 0.5, 0.565, M.water, 0.02);
  bidet(9.2, 2.8, "w"); toilet(10.89, 2.62, "e");
  vanity(10.4, 2.97, 10.89, 3.6);
  function vanity(x0: number, y0: number, x1: number, y1: number) {
    box(x0, y0, x1, y1, 0.35, 0.86, M.white, 0.02);
    box(x0 + 0.08, y0 + 0.12, x1 - 0.08, y1 - 0.12, 0.855, 0.87, M.water);
  }
  function toilet(x: number, y: number, wall: "w" | "e") {
    const d = wall === "w" ? 1 : -1;
    box(Math.min(x, x + d * 0.16), y - 0.2, Math.max(x, x + d * 0.16), y + 0.2, 0.1, 0.78, M.white, 0.03);
    box(Math.min(x + d * 0.12, x + d * 0.58), y - 0.18, Math.max(x + d * 0.12, x + d * 0.58), y + 0.18, 0.08, 0.42, M.white, 0.08);
  }
  function bidet(x: number, y: number, wall: "w" | "e") {
    const d = wall === "w" ? 1 : -1;
    box(Math.min(x, x + d * 0.54), y - 0.18, Math.max(x, x + d * 0.54), y + 0.18, 0.08, 0.4, M.white, 0.08);
    box(Math.min(x + d * 0.1, x + d * 0.44), y - 0.11, Math.max(x + d * 0.1, x + d * 0.44), y + 0.11, 0.395, 0.405, M.water, 0.004);
  }

  // --- luci: il sole arriva dal lato del terrazzo
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe6ddd0, 1.35));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.0);
  sun.position.set(-6, 46, 30);
  sun.target.position.set(7, 0, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 12, bottom: -12, near: 1, far: 110 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 5;
  scene.add(sun, sun.target);

  // --- camera e viste
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 1200);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 8; controls.maxDistance = 260;
  controls.zoomToCursor = true;
  const b3 = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number) => new THREE.Box3(new THREE.Vector3(x0, z0, y0), new THREE.Vector3(x1, z1, y1));
  const APT = b3(0.1, -0.3, 0, 14.95, CUT + 0.4, 11.2);
  // az: 0 = dal lato del terrazzo guardando la collina; el: elevazione in gradi. `back` allontana la
  // camera, `up` alza l'inquadratura (in frazioni di mezza altezza) per lasciare spazio alla collina.
  const VIEWS: Record<ViewName, { az: number; el: number; bounds: THREE.Box3; back?: number; up?: number; ctx?: boolean }> = {
    home: { az: -26, el: 24, bounds: APT, back: 1.14, up: 0.42, ctx: true },
    top: { az: 0, el: 89.5, bounds: APT },
    beds: { az: 26, el: 56, bounds: b3(6.2, -0.3, 1.2, 14.95, CUT + 0.4, 8.4), back: 1.12 },
    terrace: { az: -38, el: 20, bounds: b3(2.6, -0.3, 7.6, 14.2, 2.4, 11.2), back: 1.1, up: 0.3, ctx: true },
    hill: { az: 14, el: 10, bounds: APT, back: 1.25, up: 0.5, ctx: true },
  };
  const cornersOf = (b: THREE.Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
  const probe = new THREE.PerspectiveCamera();
  let anim = 0;
  /** Posizione e mira che inquadrano l'ingombro della vista dalla direzione data, con un margine. */
  const poseOf = (name: ViewName) => {
    const v = VIEWS[name], az = THREE.MathUtils.degToRad(v.az), el = THREE.MathUtils.degToRad(v.el), corners = cornersOf(v.bounds);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const tgt = v.bounds.getCenter(new THREE.Vector3());
    let dist = 40;
    probe.fov = camera.fov; probe.aspect = camera.aspect; probe.near = 0.5; probe.far = 400;
    probe.updateProjectionMatrix();
    const right = new THREE.Vector3(), up = new THREE.Vector3(), q = new THREE.Vector3();
    for (let k = 0; k < 6; k++) {
      probe.position.copy(dir).multiplyScalar(dist).add(tgt);
      probe.lookAt(tgt);
      probe.updateMatrixWorld();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const c of corners) { q.copy(c).project(probe); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      const halfH = Math.tan(THREE.MathUtils.degToRad(probe.fov / 2)) * dist;
      right.setFromMatrixColumn(probe.matrixWorld, 0); up.setFromMatrixColumn(probe.matrixWorld, 1);
      tgt.addScaledVector(right, ((x0 + x1) / 2) * halfH * probe.aspect).addScaledVector(up, ((y0 + y1) / 2) * halfH);
      dist *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) / 0.97;
    }
    dist *= v.back ?? 1;
    tgt.addScaledVector(up, (v.up ?? 0) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist);
    return { pos: dir.multiplyScalar(dist).add(tgt), tgt };
  };
  let current: ViewName = "home";
  function setView(name: ViewName, animate = false) {
    current = name;
    site.ctx.visible = !!VIEWS[name].ctx;
    for (const t of tags) t.el.style.display = t.views.includes(name) ? "" : "none";
    const { pos: to, tgt } = poseOf(name);
    cancelAnimationFrame(anim);
    if (!animate) { camera.position.copy(to); controls.target.copy(tgt); controls.update(); draw(); return; }
    const from = camera.position.clone(), t0 = controls.target.clone(), start = performance.now();
    const s0 = new THREE.Spherical().setFromVector3(from.clone().sub(t0)), s1 = new THREE.Spherical().setFromVector3(to.clone().sub(tgt));
    if (s1.theta - s0.theta > Math.PI) s1.theta -= 2 * Math.PI;
    if (s0.theta - s1.theta > Math.PI) s1.theta += 2 * Math.PI;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 700), e = 1 - Math.pow(1 - k, 3);
      const s = new THREE.Spherical(s0.radius + (s1.radius - s0.radius) * e, s0.phi + (s1.phi - s0.phi) * e, s0.theta + (s1.theta - s0.theta) * e);
      controls.target.lerpVectors(t0, tgt, e);
      camera.position.setFromSpherical(s).add(controls.target);
      controls.update(); draw();
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  // --- etichette HTML proiettate sul modello
  const layer = document.createElement("div");
  layer.className = "v3d-labels";
  stage.append(layer);
  const tags = LABELS.map((l) => {
    const el = document.createElement("div");
    el.className = `v3d-tag is-${l.kind}`;
    const [title, sub] = l[lang];
    const b = document.createElement("b"); b.textContent = title; el.append(b);
    if (sub) { const s = document.createElement("span"); s.textContent = sub; el.append(s); }
    layer.append(el);
    return { el, views: l.views, p: new THREE.Vector3(l.at[0], l.at[2], l.at[1]) };
  });
  const v = new THREE.Vector3();
  function draw() {
    renderer.render(scene, camera);
    const w = stage.clientWidth, h = stage.clientHeight;
    for (const t of tags) {
      v.copy(t.p).project(camera);
      t.el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * w}px,${((1 - v.y) / 2) * h}px)`;
    }
  }
  function setSize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }
  let moved = false;
  controls.addEventListener("start", () => { moved = true; cancelAnimationFrame(anim); });
  const ro = new ResizeObserver(() => { setSize(); if (!moved) setView(current); });
  ro.observe(stage);
  let raf = 0;
  const loop = () => { raf = requestAnimationFrame(loop); if (controls.update()) draw(); };
  controls.addEventListener("change", draw);
  setSize(); setView("home"); loop();

  return {
    setView: (n, a) => { moved = false; setView(n, a); },
    setSize,
    ready: new Promise((res) => requestAnimationFrame(() => { draw(); res(); })),
    dispose() { cancelAnimationFrame(raf); cancelAnimationFrame(anim); ro.disconnect(); controls.dispose(); renderer.dispose(); canvas.remove(); layer.remove(); },
  };
}
