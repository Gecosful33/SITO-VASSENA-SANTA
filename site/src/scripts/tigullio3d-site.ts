// Contesto di Fiori del Tigullio: il palazzo sotto l'appartamento (quinto piano), gli edifici vicini e la
// collina di Nozarego che sale dietro la casa, oltre il poggiolo. Dalle foto dell'annuncio si ricava
// solo l'impressione d'insieme: distanze, edifici, ville e alberi sono indicativi e ravvicinati come
// in un plastico. Stesse coordinate della pianta: X verso destra, Y verso il terrazzo; la collina è a
// Y negativo. Quota 0 = pavimento dell'appartamento.
import * as THREE from "three";

export const GROUND = -15.6; // cinque piani sotto
const HAZE = new THREE.Color(0xe4e8de);

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };

/** Metri percorsi dentro la collina: sale a nord del paese e gira verso est. */
function inHill(x: number, y: number) {
  const n = -y - 46, e = x - 64, k = 22;
  return Math.log(Math.exp(n / k) + Math.exp(e / k)) * k;
}
/** Quota del terreno: fondovalle in piano, poi il versante con qualche costone. */
export function hillAt(x: number, y: number): number {
  const d = inHill(x, y);
  if (d <= 0) return GROUND;
  const ridge = 7 * Math.sin(x / 31 + 0.8) * Math.cos(y / 43 - 0.4) + 3 * Math.sin((x + y) / 17);
  return GROUND + 78 * (1 - Math.exp(-d / 175)) + ridge * smooth(d / 70);
}

/** Campata di facciata (3 x 3 m) con una finestra e le persiane verdi: il colore del muro viene dal materiale. */
function facadeTex() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "rgba(0,0,0,0.07)"; g.fillRect(0, 122, 128, 6);
  g.fillStyle = "#f4f4f2"; g.fillRect(40, 30, 48, 70);
  g.fillStyle = "#6f8794"; g.fillRect(44, 34, 40, 62);
  g.fillStyle = "#f4f4f2"; g.fillRect(63, 34, 2, 62);
  g.fillStyle = "#4f9a78"; g.fillRect(30, 30, 10, 70); g.fillRect(88, 30, 10, 70);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildContext(root: THREE.Group, west: number) {
  const std = (color: number, rough = 0.95) => new THREE.MeshStandardMaterial({ color, roughness: rough });
  const tile = facadeTex();
  const face = (color: number, w: number, h: number) => {
    const map = tile.clone();
    map.repeat.set(Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(h / 3)));
    map.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ color, roughness: 0.95, map });
  };
  const SLATE = std(0x7c858b), TILE = std(0xb9714f), FLAT = std(0xcfc9bd), STONE = std(0xb9b3a8);

  /** Volume di un edificio con le facciate finestrate, fra le quote z0 e z1. */
  const block = (parent: THREE.Object3D, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, color: number, top: THREE.Material) => {
    const w = x1 - x0, d = y1 - y0, h = z1 - z0;
    const fx = face(color, d, h), fz = face(color, w, h);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [fx, fx, top, top, fz, fz]);
    m.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  /** Tetto a padiglione sopra il rettangolo dato. */
  const hip = (parent: THREE.Object3D, x0: number, y0: number, x1: number, y1: number, z: number, rise: number, mat: THREE.Material) => {
    const o = 0.5; x0 -= o; y0 -= o; x1 += o; y1 += o;
    const w = x1 - x0, d = y1 - y0, s = Math.min(w, d) / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const r0 = w >= d ? [x0 + s, cy] : [cx, y0 + s], r1 = w >= d ? [x1 - s, cy] : [cx, y1 - s];
    const A = [x0, z, y0], B = [x1, z, y0], C = [x1, z, y1], D = [x0, z, y1], E = [r0[0], z + rise, r0[1]], F = [r1[0], z + rise, r1[1]];
    const tris = w >= d ? [A, E, B, B, E, F, B, F, C, C, F, D, D, F, E, D, E, A] : [A, E, B, B, E, F, B, F, C, C, F, D, D, F, A, A, F, E];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(), 3));
    g.computeVertexNormals();
    const m = mat.clone(); (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    parent.add(new THREE.Mesh(g, m));
  };

  // --- il palazzo di via Tigullio 9: corpo dei piani inferiori, sempre visibile sotto la pianta.
  // Il piano attico è arretrato: il terrazzo è contornato dal canale di gronda del piano di sotto.
  const PEACH = 0xf1d0b5;
  block(root, west, 1.24, 14.89, 6.42, GROUND, -0.02, PEACH, FLAT);
  block(root, west, 6.42, 14.74, 11.17, GROUND, -0.27, PEACH, STONE);
  for (let k = 1; k <= 4; k++) { // i poggioli dei piani di sotto
    const m = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.16, 1.15), FLAT);
    m.position.set(3.85, -3.12 * k - 0.12, 0.66);
    root.add(m);
  }

  const ctx = new THREE.Group();
  root.add(ctx);

  // --- terreno: fondovalle e versante in un'unica griglia, sfumata ai bordi come un plastico
  const X0 = -150, X1 = 230, Y0 = -330, Y1 = 90, STEP = 3;
  const nx = Math.round((X1 - X0) / STEP), ny = Math.round((Y1 - Y0) / STEP);
  const tg = new THREE.PlaneGeometry(X1 - X0, Y1 - Y0, nx, ny).rotateX(-Math.PI / 2).translate((X0 + X1) / 2, 0, (Y0 + Y1) / 2);
  const tp = tg.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(tp.count * 4);
  const town = new THREE.Color(0xd8d2c4), g1 = new THREE.Color(0x86a565), g2 = new THREE.Color(0x5d8a52), g3 = new THREE.Color(0x9aae72), c = new THREE.Color(), r = rng(5);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getZ(i), d = inHill(x, y);
    tp.setY(i, hillAt(x, y));
    const n = 0.5 + 0.5 * Math.sin(x / 19 + Math.sin(y / 27) * 2) * Math.cos(y / 23 + 1.3);
    c.copy(g1).lerp(g2, n).lerp(g3, r() * 0.35);
    c.lerp(town, 1 - smooth((d + 6) / 16)).multiplyScalar(0.95 + r() * 0.08).lerp(HAZE, 0.5 * smooth((d - 60) / 260));
    const edge = Math.hypot((x - 40) / 175, (y + 125) / 195);
    col.set([c.r, c.g, c.b, 1 - smooth((edge - 0.82) / 0.18)], i * 4);
  }
  tg.setAttribute("color", new THREE.BufferAttribute(col, 4));
  tg.computeVertexNormals();
  const ground = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true }));
  ground.receiveShadow = true;
  ctx.add(ground);

  // --- edifici vicini (x0, y0, x1, y1, quota di gronda, colore, tetto): le case rosa, gialle e
  // bianche che si vedono dal terrazzo e dal poggiolo
  type Roof = "slate" | "tile" | "flat";
  const NEAR: [number, number, number, number, number, number, Roof][] = [
    [-16, -34, 20, -22, -9.5, 0xeeb5a2, "slate"], [-38, -54, -16, -41, -8.5, 0xf3e3c2, "tile"], [0, -52, 18, -40, -6.5, 0xf0d489, "tile"],
    [30, -48, 46, -34, -7.5, 0xf6efe2, "tile"], [43, -15, 59, -1, -5, 0xf2d58c, "flat"], [43, 12, 61, 28, -4, 0xcfc8ba, "flat"],
    [-9, 27, 22, 39, -3.5, 0xf4dcd6, "flat"], [-46, -4, -26, 11, -5.5, 0xf3e3c2, "tile"], [-42, 24, -22, 40, -6.5, 0xeeb5a2, "tile"],
    [33, 41, 55, 55, -5.5, 0xf6efe2, "tile"], [-6, 49, 18, 63, -7.5, 0xf0d489, "tile"], [-68, -38, -48, -22, -8.5, 0xf6efe2, "tile"],
    [64, -40, 78, -26, -6.5, 0xeeb5a2, "tile"],
  ];
  for (const [x0, y0, x1, y1, z, color, roof] of NEAR) {
    block(ctx, x0, y0, x1, y1, GROUND, z, color, FLAT);
    if (roof === "flat") { const p = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.3, 0.5, y1 - y0 + 0.3), std(0xe9e4da)); p.position.set((x0 + x1) / 2, z + 0.05, (y0 + y1) / 2); ctx.add(p); }
    else hip(ctx, x0, y0, x1, y1, z, 2.6, roof === "slate" ? SLATE : TILE);
  }

  // --- ville sul versante
  const rv = rng(23), villas: [number, number][] = [];
  const PASTEL = [0xf6efe2, 0xf3e3c2, 0xf0d489, 0xeeb5a2, 0xf4dcd6, 0xe9c9a4];
  for (let tries = 0; villas.length < 62 && tries < 4000; tries++) {
    const x = X0 + 30 + rv() * (X1 - X0 - 60), y = Y0 + 30 + rv() * (Y1 - Y0 - 60), d = inHill(x, y);
    if (d < 10 || d > 235 || villas.some(([vx, vy]) => Math.hypot(vx - x, vy - y) < 17)) continue;
    villas.push([x, y]);
    const w = 7 + rv() * 4.5, dp = 6 + rv() * 3, h = hillAt(x, y), top = h + 4.5 + rv() * 3;
    const color = new THREE.Color(PASTEL[Math.floor(rv() * PASTEL.length)]).lerp(HAZE, 0.45 * smooth((d - 60) / 240)).getHex();
    block(ctx, x - w / 2, y - dp / 2, x + w / 2, y + dp / 2, h - 5, top, color, FLAT);
    hip(ctx, x - w / 2, y - dp / 2, x + w / 2, y + dp / 2, top, 1.7, TILE);
  }

  // --- alberi: pini marittimi, ulivi e macchia, cipressi; qualche pino e palma fra le case
  const rt = rng(41), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), tint = new THREE.Color();
  const free = (x: number, y: number) => !villas.some(([vx, vy]) => Math.hypot(vx - x, vy - y) < 9);
  const scatter = (geo: THREE.BufferGeometry, n: number, colors: number[], place: (x: number, y: number, h: number, d: number) => void, fixed: [number, number][] = []) => {
    const mesh = new THREE.InstancedMesh(geo, std(0xffffff), n + fixed.length);
    let i = 0;
    const put = (x: number, y: number, d: number) => {
      place(x, y, hillAt(x, y), d);
      m4.compose(p, q, s); mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, tint.set(colors[Math.floor(rt() * colors.length)]).multiplyScalar(0.9 + rt() * 0.2).lerp(HAZE, 0.5 * smooth((d - 60) / 260)));
      i++;
    };
    for (const [x, y] of fixed) put(x, y, 0);
    for (let tries = 0; i < n + fixed.length && tries < n * 40; tries++) {
      const x = X0 + 20 + rt() * (X1 - X0 - 40), y = Y0 + 20 + rt() * (Y1 - Y0 - 40), d = inHill(x, y);
      if (d > 4 && d < 250 && free(x, y)) put(x, y, d);
    }
    mesh.count = i;
    ctx.add(mesh);
  };
  const TOWN_PINES: [number, number][] = [[-3, -37], [9, -36], [27, -24], [-24, -36], [44, 6], [-18, 17], [26, 33]];
  let trunk = 0;
  const trunks: [number, number, number, number][] = [];
  scatter(new THREE.IcosahedronGeometry(1, 1), 190, [0x4f7d4a, 0x5a8a50, 0x466f45], (x, y, h) => {
    const r = 2.4 + rt() * 1.9; trunk = 4 + rt() * 3.5;
    s.set(r, r * 0.42, r); p.set(x, h + trunk + r * 0.25, y); trunks.push([x, y, h, trunk]);
  }, TOWN_PINES);
  const tm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.32, 1, 6), std(0x7a6552), trunks.length);
  trunks.forEach(([x, y, h, t], i) => { m4.compose(p.set(x, h + t / 2, y), q, s.set(1, t + 1, 1)); tm.setMatrixAt(i, m4); });
  ctx.add(tm);
  scatter(new THREE.IcosahedronGeometry(1, 1), 900, [0x8fa878, 0x7d9c68, 0x9db384, 0x6f9560], (x, y, h) => { const r = 1.8 + rt() * 2.4; s.set(r, r * 0.8, r); p.set(x, h + r * 0.5, y); });
  scatter(new THREE.ConeGeometry(1, 1, 7), 90, [0x3f6a45, 0x35603f], (x, y, h) => { const t = 8 + rt() * 5; s.set(1.1, t, 1.1); p.set(x, h + t / 2, y); });

  return { ctx };
}
