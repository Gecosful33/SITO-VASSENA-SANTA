// Modello 3D del piano primo di Villa Franca, ricostruito dalle quote della tavola di progetto
// (scala 1:100) e arredato come nelle foto dell'annuncio. Unità: metri.
// Pianta: X verso destra, Y verso il basso della tavola; origine nell'angolo interno della camera
// con i letti singoli. Il lato in alto nella tavola (Y negativo) è quello della terrazza sul lago.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { buildSite, SITE_BOUNDS, SITE_LABELS } from "./villa3d-site";

export type Lang = "it" | "en";
export type ViewName = "home" | "top" | "lake" | "beds" | "garden";

// Il soffitto reale è a falda unica (2,86 m sul lato lago, 1,94 m sul lato opposto): qui i muri
// sono sezionati a 1,35 m, come in un plastico, per lasciare vedere gli ambienti.
const CUT = 1.35;
const TALL = 1.7; // armadi, colonne e doccia: poco oltre il taglio, per non coprire le stanze
const FLOOR_T = 0.3;

type Rect = [number, number, number, number]; // x0, y0, x1, y1
interface Opening { a: number; b: number; kind: "gap" | "window" | "glassdoor" | "door"; sill?: number; head?: number }
interface Wall { r: Rect; o?: Opening[] }

const WALLS: Wall[] = [
  // perimetro
  { r: [-0.37, -0.35, 0, 5.37] },
  { r: [0, -0.35, 12.62, 0], o: [
    { a: 0.54, b: 1.81, kind: "glassdoor", head: 2.3 },
    { a: 2.38, b: 4.29, kind: "glassdoor", head: 2.3 },
    { a: 5.71, b: 12.62, kind: "window", sill: 0.5, head: 2.4 },
  ] },
  { r: [12.62, -0.35, 13.03, 1.08] },
  { r: [13.03, 0.73, 15.38, 1.08], o: [{ a: 13.63, b: 14.9, kind: "window", sill: 0.95, head: 2.35 }] },
  { r: [15.38, 0.73, 15.76, 7.97], o: [
    { a: 1.14, b: 2.16, kind: "door", head: 2.2 },
    { a: 6.03, b: 6.73, kind: "window", sill: 1.15, head: 1.9 },
  ] },
  { r: [9.01, 7.59, 15.38, 7.97], o: [
    { a: 9.12, b: 11.28, kind: "window", sill: 0.9, head: 1.8 },
    { a: 11.54, b: 13.25, kind: "window", sill: 0.9, head: 1.8 },
  ] },
  { r: [8.67, 6.13, 9.01, 7.97] },
  { r: [2.35, 5.77, 9.01, 6.13], o: [
    { a: 2.44, b: 4.22, kind: "window", sill: 0.85, head: 2.05 },
    { a: 6.03, b: 7.65, kind: "glassdoor", head: 2.1 },
  ] },
  { r: [1.9, 4.92, 2.35, 6.13] },
  { r: [0, 4.92, 1.9, 5.37], o: [{ a: 0.1, b: 1.8, kind: "window", sill: 0.85, head: 2.15 }] },
  // tramezzi
  { r: [2.22, 0.86, 2.35, 4.92] },
  { r: [2.35, 3.26, 8.98, 3.38], o: [{ a: 2.63, b: 3.4, kind: "gap" }] },
  { r: [4.98, 3.38, 5.1, 5.77] },
  { r: [8.86, 3.38, 8.98, 5.77], o: [{ a: 4.44, b: 5.17, kind: "gap" }] },
  { r: [8.98, 4.16, 15.38, 4.29], o: [{ a: 9.6, b: 10.39, kind: "gap" }] },
  { r: [10.77, 4.29, 10.89, 5.3], o: [{ a: 4.44, b: 5.17, kind: "gap" }] },
  { r: [8.98, 5.3, 11.47, 5.44], o: [{ a: 9.63, b: 10.39, kind: "gap" }] },
  { r: [11.35, 5.44, 11.47, 7.59] },
];

// Pavimenti: marmo nella zona giorno, rovere nelle camere, nei bagni e nel disimpegno.
const MARBLE: Rect[] = [[2.35, 0, 12.62, 3.26], [8.98, 3.26, 12.62, 4.16], [12.62, 1.08, 15.38, 4.16]];
const WOOD: Rect[] = [
  [0, 0, 2.35, 4.92], [2.35, 3.26, 4.98, 5.77], [4.98, 3.26, 8.98, 5.77],
  [8.98, 4.16, 11.47, 5.44], [9.01, 5.44, 11.47, 7.59], [11.47, 4.16, 15.38, 7.59],
];
// Solaio sotto ai muri (ingombro dell'edificio).
const SLAB: Rect[] = [
  [-0.37, -0.35, 12.62, 5.37], [1.9, 5.37, 9.01, 6.13], [8.67, 6.13, 15.76, 7.97],
  [9.01, 4.16, 15.76, 6.13], [12.62, 0.73, 15.76, 4.16],
];
const TERRACE: Rect = [-0.37, -1.78, 13.92, -0.35];
const BALCONY: Rect = [5.94, 6.13, 8.67, 8.13];

export interface Label { id: string; at: [number, number, number]; kind: "bed" | "bath" | "room" | "out"; it: [string, string?]; en: [string, string?] }
export const LABELS: Label[] = [
  { id: "c1", at: [1.1, 0.3, 1.6], kind: "bed", it: ["Camera 1", "2 letti singoli"], en: ["Bedroom 1", "2 single beds"] },
  { id: "c2", at: [7.05, 3.5, 1.6], kind: "bed", it: ["Camera 2", "letto matrimoniale · balcone"], en: ["Bedroom 2", "double bed · balcony"] },
  { id: "c3", at: [13.15, 4.4, 1.6], kind: "bed", it: ["Camera 3", "letto matrimoniale · scrivania"], en: ["Bedroom 3", "double bed · desk"] },
  { id: "b1", at: [3.6, 4.7, 1.3], kind: "bath", it: ["Bagno 1", "vasca"], en: ["Bathroom 1", "bathtub"] },
  { id: "b2", at: [10.2, 6.6, 1.3], kind: "bath", it: ["Bagno 2", "doccia · lavatrice"], en: ["Bathroom 2", "shower · washer"] },
  { id: "liv", at: [5.6, 1.7, 1.4], kind: "room", it: ["Soggiorno", "divani e TV"], en: ["Living room", "sofas and TV"] },
  { id: "din", at: [9.95, 1.0, 1.4], kind: "room", it: ["Pranzo", "tavolo per 6"], en: ["Dining", "table for 6"] },
  { id: "kit", at: [13.9, 2.9, 1.5], kind: "room", it: ["Cucina"], en: ["Kitchen"] },
  { id: "ter", at: [8.6, -1.1, 0.6], kind: "out", it: ["Terrazza", "vista lago"], en: ["Terrace", "lake view"] },
  { id: "ing", at: [16.4, 1.5, 0.9], kind: "out", it: ["Ingresso"], en: ["Entrance"] },
];

const C = {
  paper: 0xefe9df, wall: 0xf6f2ea, wallYellow: 0xf3dfa0, cap: 0x4a4641, plinth: 0xd9d1c3,
  wood: 0xc79a66, stone: 0xb9b3a8, white: 0xfbfaf7, linen: 0xf4f1ea, throw: 0x34557f,
  grey: 0xa29f99, dark: 0x2b2a28, steel: 0xc9ccce, glass: 0xa9cfe0, frame: 0xffffff, water: 0xbfe0ea,
};

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// Generatore deterministico: le venature sono uguali a ogni caricamento.
function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

function marbleTex() { // lastre 120x120 con venatura grigia, 1 ripetizione = 2,4 m
  return canvasTex(512, 512, (g) => {
    const r = rng(7);
    g.fillStyle = "#f4f2ee"; g.fillRect(0, 0, 512, 512);
    g.lineCap = "round";
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(120,125,135,${0.08 + r() * 0.2})`;
      g.lineWidth = 0.6 + r() * 2.4;
      let x = r() * 512, y = r() * 512;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.3) * 90; y += (r() - 0.5) * 70; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = "rgba(150,150,150,0.35)"; g.lineWidth = 1.5;
    g.strokeRect(0, 0, 256, 256); g.strokeRect(256, 0, 256, 256); g.strokeRect(0, 256, 256, 256); g.strokeRect(256, 256, 256, 256);
  }, [1 / 2.4, 1 / 2.4]);
}
function woodTex() { // doghe da 20 cm, 1 ripetizione = 1,6 m
  return canvasTex(512, 512, (g) => {
    const r = rng(3);
    for (let i = 0; i < 8; i++) {
      const l = 62 + r() * 9;
      g.fillStyle = `hsl(30 42% ${l}%)`; g.fillRect(0, i * 64, 512, 64);
      for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(90,55,20,${0.03 + r() * 0.05})`; g.fillRect(0, i * 64 + r() * 64, 512, 1 + r() * 2); }
      g.fillStyle = "rgba(70,40,15,0.45)"; g.fillRect(0, i * 64, 512, 1.5);
      const j = r() * 512; g.fillRect(j, i * 64, 1.5, 64);
    }
  }, [1 / 1.6, 1 / 1.6]);
}

export interface Viewer<V extends string = ViewName> {
  setView(name: V, animate?: boolean): void;
  setSize(): void;
  dispose(): void;
  ready: Promise<void>;
}

export function mountVilla(stage: HTMLElement, lang: Lang, opts: { labels?: boolean } = {}): Viewer {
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
    wall: std(C.wall, 0.95), yellow: std(C.wallYellow, 0.95), cap: std(C.cap, 0.9), plinth: std(C.plinth, 1),
    marble: std(0xffffff, 0.35, { map: marbleTex() }), wood: std(0xffffff, 0.7, { map: woodTex() }),
    stone: std(C.stone, 0.95), white: std(C.white, 0.6), linen: std(C.linen, 0.95), throw: std(C.throw, 0.9),
    grey: std(C.grey, 0.8), dark: std(C.dark, 0.5), steel: std(C.steel, 0.3, { metalness: 0.6 }), frame: std(C.frame, 0.6),
    water: std(C.water, 0.2),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
  };

  const add = (m: THREE.Mesh, cast = true, receive = true) => { m.castShadow = cast; m.receiveShadow = receive; root.add(m); return m; };
  /** Parallelepipedo da (x0,y0) a (x1,y1) in pianta, fra le quote z0 e z1. */
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: THREE.Material | THREE.Material[], round = 0) => {
    const w = x1 - x0, d = y1 - y0, h = z1 - z0;
    const g = round > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2, d / 2, h / 2)) : new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x0 + w / 2, z0 + h / 2, y0 + d / 2);
    return add(m, mat !== M.glass, true);
  };
  /** Tratto di muro fino al piano di sezione (sommità scura) o fino a `top` (parapetto di finestra). */
  const wallPiece = (r: Rect, top: number | null, mat: THREE.Material) =>
    box(r[0], r[1], r[2], r[3], 0, top ?? CUT, [mat, mat, top === null ? M.cap : mat, mat, mat, mat]);

  // --- solai (il volume del piano terra è nel modulo delle aree esterne)
  for (const r of SLAB) box(r[0], r[1], r[2], r[3], -FLOOR_T, -0.02, M.wall);
  for (const r of MARBLE) floor(r, M.marble);
  for (const r of WOOD) floor(r, M.wood);
  function floor(r: Rect, mat: THREE.MeshStandardMaterial) {
    const g = new THREE.PlaneGeometry(r[2] - r[0], r[3] - r[1]).rotateX(-Math.PI / 2);
    const uv = g.attributes.uv as THREE.BufferAttribute; // UV in metri, così la trama non si deforma
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) + (r[0] + r[2]) / 2, p.getZ(i) + (r[1] + r[3]) / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.set((r[0] + r[2]) / 2, 0, (r[1] + r[3]) / 2);
    add(m, false, true);
  }

  // --- muri con aperture
  for (const w of WALLS) {
    const horiz = w.r[2] - w.r[0] >= w.r[3] - w.r[1];
    const [s, e] = horiz ? [w.r[0], w.r[2]] : [w.r[1], w.r[3]];
    const sub = (a: number, b: number): Rect => (horiz ? [a, w.r[1], b, w.r[3]] : [w.r[0], a, w.r[2], b]);
    const mat = M.wall;
    let cur = s;
    for (const o of [...(w.o ?? [])].sort((p, q) => p.a - q.a)) {
      if (o.a > cur) wallPiece(sub(cur, o.a), null, mat);
      const r = sub(o.a, o.b);
      if (o.kind !== "gap") {
        const sill = o.sill ?? 0, head = Math.min(o.head ?? 2.2, CUT);
        if (sill > 0) wallPiece(r, sill, mat);
        const mid = horiz ? (r[1] + r[3]) / 2 : (r[0] + r[2]) / 2;
        const pane = (a: number, b: number, z0: number, z1: number, m: THREE.Material, t: number) =>
          horiz ? box(a, mid - t, b, mid + t, z0, z1, m) : box(mid - t, a, mid + t, b, z0, z1, m);
        if (o.kind === "door") pane(o.a, o.b, 0, head, M.white, 0.03);
        else {
          pane(o.a, o.b, sill, head, M.glass, 0.012);
          pane(o.a, o.b, sill, sill + 0.06, M.frame, 0.035);
          const n = Math.max(1, Math.round((o.b - o.a) / 1.15));
          for (let i = 0; i <= n; i++) {
            const x = o.a + ((o.b - o.a) * i) / n;
            pane(Math.max(o.a, x - 0.03), Math.min(o.b, x + 0.03), sill, head, M.frame, 0.035);
          }
        }
      }
      cur = o.b;
    }
    if (cur < e) wallPiece(sub(cur, e), null, mat);
  }
  // Zona giorno: le pareti sono gialle. Fodera sottile sulle facce interne (x0, y0, x1, y1, altezza).
  const Y = 0.015;
  const liners: [number, number, number, number, number?][] = [
    [4.29, 0, 5.71, Y], [5.71, 0, 12.62, Y, 0.5], [2.35, 0.86, 2.35 + Y, 3.26], [3.4, 3.26 - Y, 8.98, 3.26],
    [2.35, 3.26 - Y, 2.63, 3.26], [8.98, 3.26, 8.98 + Y, 4.16], [8.98, 4.16 - Y, 9.6, 4.16], [10.39, 4.16 - Y, 11.9, 4.16],
    [12.62 - Y, 0, 12.62, 1.08], [12.62, 1.08, 13.63, 1.08 + Y], [14.9, 1.08, 15.38, 1.08 + Y], [13.63, 1.08, 14.9, 1.08 + Y, 0.95],
    [15.38 - Y, 1.08, 15.38, 1.14], [15.38 - Y, 2.16, 15.38, 2.35],
  ];
  for (const [x0, y0, x1, y1, h] of liners) box(x0, y0, x1, y1, 0, (h ?? CUT) - 0.002, M.yellow);

  // --- terrazza sul lago e balcone
  const deck = (r: Rect) => box(r[0], r[1], r[2], r[3], -0.22, -0.03, M.stone);
  deck(TERRACE); deck(BALCONY);
  const rail = (x0: number, y0: number, x1: number, y1: number) => {
    box(x0, y0, x1, y1, -0.03, 1.0, M.glass);
    box(x0, y0, x1, y1, 1.0, 1.04, M.steel);
  };
  rail(TERRACE[0], TERRACE[1], TERRACE[2], TERRACE[1] + 0.03);
  rail(TERRACE[0], TERRACE[1], TERRACE[0] + 0.03, TERRACE[3]);
  rail(TERRACE[2] - 0.03, TERRACE[1], TERRACE[2], TERRACE[3] + 1.08);
  rail(BALCONY[0], BALCONY[3] - 0.03, BALCONY[2], BALCONY[3]);
  rail(BALCONY[0], BALCONY[1], BALCONY[0] + 0.03, BALCONY[3]);
  box(5.29, -1.75, 5.7, -1.37, -0.22, CUT, [M.plinth, M.plinth, M.cap, M.plinth, M.plinth, M.plinth]); // pilastro in pietra della terrazza
  lounger(1.2, -1.45); lounger(3.2, -1.45);
  function lounger(x: number, y: number) {
    box(x, y, x + 1.25, y + 0.6, 0.22, 0.3, M.linen, 0.03);
    box(x + 1.2, y, x + 1.75, y + 0.6, 0.3, 0.38, M.linen, 0.03).rotation.z = 0.5;
    for (const dx of [0.1, 1.1]) box(x + dx, y + 0.05, x + dx + 0.05, y + 0.55, 0, 0.22, M.steel);
  }
  chair(7.0, 7.0, "n", M.linen);

  // --- pianerottolo d'ingresso (le rampe della scala esterna sono nel modulo delle aree esterne)
  box(15.76, 0.67, 16.97, 2.22, -0.2, 0, M.stone);
  rail(16.94, 0.67, 16.97, 2.22);
  rail(15.76, 0.67, 16.97, 0.7);

  // --- giardino, lago, parcheggio
  renderer.localClippingEnabled = true;
  const site = buildSite(root);

  // --- arredi
  function bed(x0: number, y0: number, x1: number, y1: number, head: "n" | "s" | "e" | "w", pillows: 1 | 2) {
    box(x0, y0, x1, y1, 0.04, 0.3, M.white, 0.03);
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
    at(-0.02, 0.06, 0, 1, 0.04, 0.95, M.white, 0.02); // testata
    if (pillows === 1) at(0.14, 0.5, 0.14, 0.86, 0.5, 0.64, M.white, 0.06);
    else { at(0.14, 0.5, 0.06, 0.47, 0.5, 0.64, M.white, 0.06); at(0.14, 0.5, 0.53, 0.94, 0.5, 0.64, M.white, 0.06); }
    at(len * 0.66, len * 0.92, -0.01, 1.01, 0.3, 0.545, M.throw, 0.04); // plaid blu: segnala i letti
  }
  function chair(x: number, y: number, back: "n" | "s" | "e" | "w", mat: THREE.Material = M.white) {
    const s = 0.44;
    box(x, y, x + s, y + s, 0.4, 0.46, mat, 0.02);
    for (const [dx, dy] of [[0.02, 0.02], [s - 0.06, 0.02], [0.02, s - 0.06], [s - 0.06, s - 0.06]]) box(x + dx, y + dy, x + dx + 0.04, y + dy + 0.04, 0, 0.4, mat);
    if (back === "n") box(x, y, x + s, y + 0.05, 0.46, 0.92, mat, 0.02);
    if (back === "s") box(x, y + s - 0.05, x + s, y + s, 0.46, 0.92, mat, 0.02);
    if (back === "w") box(x, y, x + 0.05, y + s, 0.46, 0.92, mat, 0.02);
    if (back === "e") box(x + s - 0.05, y, x + s, y + s, 0.46, 0.92, mat, 0.02);
  }
  function sofa(x0: number, y0: number, x1: number, y1: number, back: "n" | "s" | "e" | "w") {
    box(x0, y0, x1, y1, 0.06, 0.42, M.white, 0.06);
    const t = 0.22, zb = 0.8, za = 0.6;
    if (back === "s") { box(x0, y1 - t, x1, y1, 0.06, zb, M.white, 0.07); box(x0, y0, x0 + t, y1, 0.06, za, M.white, 0.07); box(x1 - t, y0, x1, y1, 0.06, za, M.white, 0.07); }
    if (back === "n") { box(x0, y0, x1, y0 + t, 0.06, zb, M.white, 0.07); box(x0, y0, x0 + t, y1, 0.06, za, M.white, 0.07); box(x1 - t, y0, x1, y1, 0.06, za, M.white, 0.07); }
    if (back === "e") { box(x1 - t, y0, x1, y1, 0.06, zb, M.white, 0.07); box(x0, y0, x1, y0 + t, 0.06, za, M.white, 0.07); box(x0, y1 - t, x1, y1, 0.06, za, M.white, 0.07); }
    if (back === "w") { box(x0, y0, x0 + t, y1, 0.06, zb, M.white, 0.07); box(x0, y0, x1, y0 + t, 0.06, za, M.white, 0.07); box(x0, y1 - t, x1, y1, 0.06, za, M.white, 0.07); }
  }
  const disc = (x: number, y: number, r: number, z0: number, z1: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, z1 - z0, 32), mat);
    m.position.set(x, (z0 + z1) / 2, y);
    return add(m);
  };

  // Camera 1: due letti singoli in fila lungo la parete esterna, armadio sul tramezzo.
  bed(0.05, 0.75, 0.95, 2.75, "n", 1);
  bed(0.05, 2.87, 0.95, 4.87, "n", 1);
  box(1.66, 1.2, 2.22, 4.85, 0, TALL, M.grey);
  // Camera 2: matrimoniale con la testata verso il soggiorno, portafinestra sul balcone.
  bed(6.25, 3.42, 7.85, 5.42, "n", 2);
  box(5.1, 3.5, 5.66, 5.65, 0, TALL, M.grey);
  box(5.85, 3.42, 6.2, 3.77, 0.3, 0.42, M.grey); box(7.9, 3.42, 8.25, 3.77, 0.3, 0.42, M.grey);
  // Camera 3: matrimoniale, scrivania, armadio sotto la falda.
  bed(12.35, 4.33, 13.95, 6.33, "n", 2);
  box(11.95, 4.33, 12.3, 4.68, 0.3, 0.42, M.grey); box(14.0, 4.33, 14.35, 4.68, 0.3, 0.42, M.grey);
  box(13.35, 7.03, 15.3, 7.59, 0, TALL, M.grey);
  box(11.47, 6.0, 12.02, 7.2, 0.7, 0.75, M.dark);
  for (const [dx, dy] of [[0.02, 0.02], [0.49, 0.02], [0.02, 1.14], [0.49, 1.14]]) box(11.47 + dx, 6.0 + dy, 11.51 + dx, 6.04 + dy, 0, 0.7, M.dark);
  chair(12.1, 6.38, "e");

  // Bagno 1: vasca, lavabo, sanitari.
  box(4.26, 3.4, 4.98, 5.1, 0, 0.56, M.white, 0.04);
  box(4.33, 3.47, 4.91, 5.03, 0.5, 0.565, M.water, 0.02);
  box(3.45, 3.38, 4.2, 3.86, 0.5, 0.86, M.white, 0.02);
  box(3.62, 3.46, 4.03, 3.78, 0.855, 0.87, M.steel);
  toilet(2.37, 5.2, "w"); bidet(2.37, 4.55, "w");
  // Bagno 2: doccia, mobile lavabo con lavatrice, sanitari.
  box(10.45, 5.44, 11.35, 6.34, 0, 0.06, M.white);
  box(10.45, 5.44, 10.47, 6.34, 0.06, TALL, M.glass); box(10.45, 6.32, 11.35, 6.34, 0.06, TALL, M.glass);
  box(9.01, 5.75, 9.53, 6.85, 0, 0.86, M.white, 0.02);
  box(9.1, 6.0, 9.44, 6.6, 0.855, 0.87, M.steel);
  box(9.01, 6.87, 9.57, 7.47, 0, 0.86, M.white, 0.03);
  const drum = disc(9.575, 7.17, 0.2, 0, 0.02, M.dark); drum.rotation.z = Math.PI / 2; drum.position.y = 0.45;
  toilet(11.33, 7.05, "e"); bidet(11.33, 6.5, "e");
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

  // Soggiorno: due divani bianchi, tavolino, TV fra portafinestra e vetrata.
  sofa(4.15, 2.3, 6.45, 3.2, "s");
  sofa(6.95, 0.75, 7.85, 2.65, "e");
  box(4.85, 1.05, 5.95, 1.75, 0.04, 0.34, M.white, 0.02);
  box(4.4, 0.06, 5.6, 0.46, 0, 0.36, M.white, 0.02);
  box(4.5, 0.22, 5.5, 0.26, 0.42, 1.05, M.dark); box(4.9, 0.16, 5.1, 0.32, 0.36, 0.42, M.dark);
  disc(3.85, 2.85, 0.24, 0.5, 0.53, M.dark); disc(3.85, 2.85, 0.02, 0, 0.5, M.dark);
  // Pranzo: tavolo in cristallo con sei sedie, davanti alla vetrata sul lago.
  const glassTop = M.glass.clone(); glassTop.opacity = 0.42;
  box(9.0, 0.55, 10.9, 1.5, 0.72, 0.75, glassTop);
  for (const [x, y] of [[9.05, 0.6], [10.77, 0.6], [9.05, 1.37], [10.77, 1.37]]) box(x, y, x + 0.08, y + 0.08, 0, 0.72, M.glass);
  chair(9.28, 0.12, "n"); chair(10.18, 0.12, "n"); chair(9.28, 1.5, "s"); chair(10.18, 1.5, "s");
  chair(8.5, 0.8, "w"); chair(10.96, 0.8, "e");
  // Cucina a L: colonne, lavello sul lato lungo, piano cottura e forno verso l'ingresso.
  box(11.9, 3.55, 13.0, 4.16, 0, TALL, M.white);
  box(13.0, 3.56, 15.38, 4.16, 0, 0.88, M.white); box(13.0, 3.54, 15.38, 4.16, 0.88, 0.92, M.linen);
  box(14.76, 2.35, 15.38, 3.56, 0, 0.88, M.white); box(14.74, 2.35, 15.38, 3.56, 0.88, 0.92, M.linen);
  box(13.55, 3.68, 14.25, 4.05, 0.915, 0.925, M.steel);
  box(14.84, 2.55, 15.3, 3.25, 0.915, 0.925, M.dark);
  box(14.75, 2.6, 14.765, 3.2, 0.2, 0.75, M.dark);

  // --- luci
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe6ddd0, 1.35));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.0);
  sun.position.set(2, 46, 14);
  sun.target.position.set(9, -3, -10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 38, bottom: -38, near: 1, far: 110 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 5;
  scene.add(sun, sun.target);
  // --- camera e viste
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 500);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minDistance = 8; controls.maxDistance = 170;
  controls.zoomToCursor = true;
  // az: 0 = da "sotto" la tavola (lato monte) guardando il lago; el: elevazione in gradi.
  const VIEWS: Record<ViewName, { az: number; el: number }> = {
    home: { az: -20, el: 52 },
    top: { az: 0, el: 89.5 },
    lake: { az: 162, el: 42 },
    beds: { az: 24, el: 58 },
    garden: { az: 214, el: 38 },
  };
  // Ingombro da tenere sempre nell'inquadratura (terrazza, balcone e scala compresi).
  const BOUNDS = new THREE.Box3(new THREE.Vector3(-0.4, -1.2, -1.8), new THREE.Vector3(17, CUT + 0.5, 8.15));
  const cornersOf = (b: THREE.Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
  const probe = new THREE.PerspectiveCamera();
  let anim = 0;
  /** Posizione e mira che inquadrano tutto il modello dalla direzione data, con un margine. */
  const poseOf = (name: ViewName) => {
    const az = THREE.MathUtils.degToRad(VIEWS[name].az), el = THREE.MathUtils.degToRad(VIEWS[name].el);
    const bounds = name === "garden" ? SITE_BOUNDS : BOUNDS, corners = cornersOf(bounds);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const tgt = bounds.getCenter(new THREE.Vector3());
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
    if (name === "garden") dist *= 0.96; // l'ingombro del lotto è un parallelepipedo largo: si può stringere
    return { pos: dir.multiplyScalar(dist).add(tgt), tgt };
  };
  let current: ViewName = "home";
  function setView(name: ViewName, animate = false) {
    current = name;
    layer.classList.toggle("is-garden", name === "garden");
    site.veg.visible = name === "garden";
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
  const all = [...LABELS, ...SITE_LABELS.map((l) => ({ ...l, kind: "site" }))];
  const tags = (opts.labels === false ? [] : all).map((l) => {
    const el = document.createElement("div");
    el.className = `v3d-tag is-${l.kind}`;
    const [title, sub] = l[lang];
    const b = document.createElement("b"); b.textContent = title; el.append(b);
    if (sub) { const s = document.createElement("span"); s.textContent = sub; el.append(s); }
    layer.append(el);
    return { el, p: new THREE.Vector3(l.at[0], l.at[2], l.at[1]) };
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
