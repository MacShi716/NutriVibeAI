/**
 * One lazily loaded three.js layer shared by every 3D view on the site.
 *
 * All geometry is procedural (three.js primitives built at runtime). There are
 * no downloaded models, textures or fonts, so there is nothing to license
 * beyond three.js itself (MIT). This module is only ever loaded with a dynamic
 * import() from a client component, so it never runs during the static export.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { CookAction, IngredientPiece, StepPlan } from "../recipe-3d";
import { plateSlots } from "./plate-slots";

export type StageMode = "ingredients" | "steps" | "hero";

export type StageOptions = {
  mode: StageMode;
  pieces: IngredientPiece[];
  steps?: StepPlan[];
  step?: number;
  dark: boolean;
  /** Warm key/lamp color from the --nv-scene-light token. */
  sceneLight?: string;
  /** false = reduced motion: render still frames on demand, no loop. */
  motion: boolean;
  labels?: boolean;
  onPick?: (index: number) => void;
  /** Hero: ingredient names already on the plate (in placement order). */
  placed?: string[];
  /** Hero: called whenever the user puts an ingredient on or takes it off the plate. */
  onPlacedChange?: (names: string[]) => void;
};

export type StageController = {
  setStep(index: number): void;
  setPieces(pieces: IngredientPiece[]): void;
  setDark(dark: boolean, sceneLight?: string): void;
  highlight(index: number | null): void;
  dispose(): void;
};

type Updater = (t: number, dt: number) => void;

const TAU = Math.PI * 2;

/** Pale pieces wash out on the cream day table, so deepen them a little by day. */
function dayTone(color: string): string {
  const c = new THREE.Color(color);
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (l <= 0.45) return color;
  return `#${c.lerp(new THREE.Color("#a97b3f"), Math.min(0.42, (l - 0.45) * 0.9)).getHexString()}`;
}

function mat(color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...opts });
}

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashName(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** One mesh (or small group) for a single chunk of an ingredient. */
function isOnion(name: string): boolean {
  const n = name.toLowerCase();
  return ["양파", "onion", "葱头", "洋葱"].some((w) => n.includes(w.toLowerCase()));
}

function chunkMesh(piece: IngredientPiece, rnd: () => number): THREE.Object3D {
  const m = mat(piece.color);
  if (isOnion(piece.name)) {
    const g = new THREE.Group();
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), m);
    bulb.scale.set(1, 0.92, 1);
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 8), mat("#6b9a4a"));
    top.position.y = 0.24;
    g.add(bulb, top);
    return g;
  }
  switch (piece.kind) {
    case "mushroom": {
      const g = new THREE.Group();
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 10, 0, TAU, 0, Math.PI / 2), m);
      cap.position.y = 0.18;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.22, 12), mat("#efe6d6"));
      stem.position.y = 0.08;
      g.add(cap, stem);
      return g;
    }
    case "egg": {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 20, 14),
        mat(piece.color, { roughness: 0.45 })
      );
      shell.scale.set(1, 1.28, 1);
      // Darker band around the equator so pale eggs read on the day table.
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.195, 0.018, 8, 24),
        mat("#c9a056", { roughness: 0.55 })
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.02;
      g.add(shell, band);
      return g;
    }
    case "liquid": {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.42, 18),
        mat(piece.color, { transparent: true, opacity: 0.88, roughness: 0.15 })
      );
      body.position.y = 0.21;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.16, 12), mat("#e8eef2", { roughness: 0.2 }));
      neck.position.y = 0.5;
      g.add(body, neck);
      return g;
    }
    case "noodle": {
      const g = new THREE.Group();
      for (let i = 0; i < 3; i += 1) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18 - i * 0.03, 0.035, 8, 26), m);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.04 + i * 0.06;
        g.add(ring);
      }
      return g;
    }
    default:
      break;
  }
  let geo: THREE.BufferGeometry;
  switch (piece.shape) {
    case "box":
      geo = new THREE.BoxGeometry(0.42, 0.26, 0.36);
      break;
    case "capsule":
      geo = new THREE.CapsuleGeometry(0.13, 0.34, 6, 12);
      break;
    case "cylinder":
      geo = new THREE.CylinderGeometry(0.14, 0.14, 0.4, 16);
      break;
    case "cone":
      geo = new THREE.ConeGeometry(0.16, 0.46, 14);
      break;
    case "leaf":
      geo = new THREE.SphereGeometry(0.3, 16, 8);
      break;
    default:
      geo = new THREE.SphereGeometry(0.2, 18, 12);
  }
  const mesh = new THREE.Mesh(geo, m);
  if (piece.shape === "leaf") mesh.scale.set(1, 0.14, 0.62);
  if (piece.shape === "capsule") mesh.rotation.z = Math.PI / 2;
  if (piece.kind === "grain" || piece.kind === "spice") mesh.scale.multiplyScalar(0.55);
  mesh.rotation.y = rnd() * TAU;
  return mesh;
}

/** A small cluster that stands for one ingredient. Scale is relative to the recipe's largest amount. */
function pieceGroup(piece: IngredientPiece, seed = 0): THREE.Group {
  const rnd = seeded(hashName(piece.name) + seed);
  const g = new THREE.Group();
  const n = piece.count;
  for (let i = 0; i < n; i += 1) {
    const c = chunkMesh(piece, rnd);
    const a = (i / n) * TAU + rnd();
    const r = n === 1 ? 0 : 0.16 + rnd() * 0.08;
    c.position.x += Math.cos(a) * r;
    c.position.z += Math.sin(a) * r;
    c.position.y += i % 2 === 0 ? 0 : 0.05;
    g.add(c);
  }
  g.scale.setScalar(piece.scale);
  g.userData.piece = piece;
  return g;
}

function labelSprite(text: string, dark: boolean): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font =
    '600 30px system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "PingFang SC", "Noto Sans SC", sans-serif';
  const label = text.length > 14 ? `${text.slice(0, 13)}…` : text;
  let w = 220;
  if (ctx) {
    ctx.font = font;
    w = Math.ceil(ctx.measureText(label).width) + 36;
  }
  canvas.width = w;
  canvas.height = 52;
  if (ctx) {
    ctx.font = font;
    ctx.fillStyle = dark ? "rgba(24,26,32,0.86)" : "rgba(255,255,255,0.92)";
    const r = 24;
    ctx.beginPath();
    ctx.moveTo(r, 2);
    ctx.arcTo(w - 2, 2, w - 2, 50, r);
    ctx.arcTo(w - 2, 50, 2, 50, r);
    ctx.arcTo(2, 50, 2, 2, r);
    ctx.arcTo(2, 2, w - 2, 2, r);
    ctx.fill();
    ctx.fillStyle = dark ? "#f1f3f5" : "#1f2937";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 18, 27);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set((w / 52) * 0.26, 0.26, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    const list = Array.isArray(m) ? m : m ? [m] : [];
    for (const x of list) {
      const map = (x as THREE.SpriteMaterial).map;
      if (map) map.dispose();
      x.dispose();
    }
  });
}

function clearGroup(g: THREE.Group) {
  for (const child of [...g.children]) {
    g.remove(child);
    disposeTree(child);
  }
}

// ---------- kitchen props ----------

function board(): THREE.Group {
  const g = new THREE.Group();
  // Slightly deeper wood so pale ingredients (egg/tofu/rice) separate in day mode.
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 2.1), mat("#b8884e", { roughness: 0.82 }));
  top.position.y = -0.08;
  const juice = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.025, 8, 40), mat("#a07440", { roughness: 0.9 }));
  juice.rotation.x = Math.PI / 2;
  juice.position.y = 0.01;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.04, 2.15), mat("#9a6f3c", { roughness: 0.85 }));
  edge.position.y = -0.17;
  g.add(top, juice, edge);
  return g;
}

function plate(radius = 1.1): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.8, 0.1, 48), mat("#f7f5ef", { roughness: 0.3 }));
  base.position.y = 0.05;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.05, 10, 64), mat("#ece8de", { roughness: 0.3 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.11;
  g.add(base, rim);
  return g;
}

function bowl(color = "#f3efe6", radius = 0.95): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 40, 20, 0, TAU, Math.PI / 2, Math.PI / 2),
    mat(color, { side: THREE.DoubleSide, roughness: 0.35 })
  );
  shell.position.y = radius * 0.92;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.04, 8, 48), mat(color));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = radius * 0.92;
  g.add(shell, rim);
  return g;
}

function pot(): THREE.Group {
  const g = new THREE.Group();
  const steel = mat("#a8b0b8", { metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.95, 1.05, 40, 1, true), steel);
  body.position.y = 0.55;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.95, 40), steel);
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.y = 0.04;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.97, 40),
    mat("#d9a066", { transparent: true, opacity: 0.85, roughness: 0.1 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.78;
  water.name = "liquid";
  for (const s of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 8, 16, Math.PI), steel);
    handle.position.set(s * 1.05, 0.9, 0);
    handle.rotation.z = s * -Math.PI / 2;
    g.add(handle);
  }
  g.add(body, bottom, water);
  return g;
}

function pan(): THREE.Group {
  const g = new THREE.Group();
  const dark = mat("#2f3238", { metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.95, 0.1, 40), dark);
  base.position.y = 0.05;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.05, 0.2, 40, 1, true), dark);
  wall.position.y = 0.18;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.16), mat("#5a3d2b"));
  handle.position.set(1.65, 0.24, 0);
  g.add(base, wall, handle);
  return g;
}

function burner(): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.06, 8, 32), mat("#3a3d42", { metalness: 0.6 }));
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const flameMat = new THREE.MeshBasicMaterial({ color: "#4fa3ff", transparent: true, opacity: 0.85 });
  for (let i = 0; i < 12; i += 1) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 8), flameMat);
    const a = (i / 12) * TAU;
    f.position.set(Math.cos(a) * 0.7, 0.14, Math.sin(a) * 0.7);
    f.name = "flame";
    g.add(f);
  }
  g.position.y = -0.2;
  return g;
}

function knife(): THREE.Group {
  const g = new THREE.Group();
  const steel = mat("#f2f5f8", { metalness: 0.92, roughness: 0.16 });
  // Profile in X/Y facing the camera (thin in Z), pointed tip on the left.
  const shape = new THREE.Shape();
  shape.moveTo(0.5, -0.02);
  shape.lineTo(0.5, 0.2);
  shape.quadraticCurveTo(0.1, 0.22, -0.35, 0.14);
  shape.lineTo(-0.85, 0.02);
  shape.lineTo(-0.85, -0.02);
  shape.lineTo(0.5, -0.02);
  const blade = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 }),
    steel
  );
  blade.position.z = -0.025;
  const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.12), mat("#5c6570", { metalness: 0.75, roughness: 0.3 }));
  bolster.position.set(0.58, 0.08, 0);
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 4, 10), mat("#3b2416", { roughness: 0.8 }));
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0.95, 0.08, 0);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), mat("#d4af37", { metalness: 0.85 }));
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0.82, 0.08, 0);
  g.add(blade, bolster, handle, pin);
  return g;
}

/** Local x of the blade tip in knife(); the cut pivot is placed on the tip. */
const KNIFE_TIP_X = 0.85;

/** Horizontal inner radius of the mixing bowl at height y (bowl radius 0.95, centre y 0.874). */
function bowlInnerRadius(y: number, radius = 0.95): number {
  const centre = radius * 0.92;
  if (y >= centre) return radius;
  const dy = y - centre;
  return Math.sqrt(Math.max(0, radius * radius - dy * dy));
}

/**
 * Keeps an ingredient group inside the mixing bowl. Checks the group's bounds
 * at their lowest and widest points against the bowl's curved wall and moves
 * the group inward / upward until everything is inside.
 */
/**
 * Union of the geometry bounds of obj and its children, expressed in the local
 * space of `space` (ignores any rotation above `space`, e.g. drag rotation).
 */
function boundsInSpace(obj: THREE.Object3D, space: THREE.Object3D): THREE.Box3 {
  obj.updateWorldMatrix(true, true);
  space.updateWorldMatrix(true, false);
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const out = new THREE.Box3();
  const m = new THREE.Matrix4();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || (o as THREE.Sprite).isSprite) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    if (!bb) return;
    m.multiplyMatrices(inv, mesh.matrixWorld);
    out.union(bb.clone().applyMatrix4(m));
  });
  return out;
}

/**
 * Keeps an ingredient group inside the mixing bowl. The bowl is the lower half
 * of a sphere (radius 0.95, centre y 0.874), so it narrows toward the bottom.
 * Bounds are measured in content space so drag rotation does not skew them.
 */
function keepInsideBowl(n: THREE.Object3D, space: THREE.Object3D, bowlRadius = 0.95) {
  const rim = bowlRadius * 0.92;
  const bottom = rim - bowlRadius + 0.05;
  for (let iter = 0; iter < 8; iter += 1) {
    const box = boundsInSpace(n, space);
    if (box.isEmpty()) return;
    if (box.min.y < bottom) {
      n.position.y += bottom - box.min.y;
      continue;
    }
    let reach = 0;
    for (const x of [box.min.x, box.max.x]) {
      for (const z of [box.min.z, box.max.z]) reach = Math.max(reach, Math.hypot(x, z));
    }
    const allowed = bowlInnerRadius(box.min.y, bowlRadius) - 0.04;
    if (reach <= allowed) return;
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const rc = Math.hypot(cx, cz);
    if (rc < 0.03) {
      // Centred but too wide for this height: move up into the wider part.
      n.position.y += 0.06;
      continue;
    }
    const step = Math.min(rc, reach - allowed);
    n.position.x -= (cx / rc) * step;
    n.position.z -= (cz / rc) * step;
  }
}

function whisk(): THREE.Group {
  const g = new THREE.Group();
  const wire = mat("#cfd5db", { metalness: 0.8, roughness: 0.25 });
  for (let i = 0; i < 4; i += 1) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.012, 6, 24), wire);
    loop.scale.y = 1.8;
    loop.rotation.y = (i / 4) * Math.PI;
    loop.position.y = 0.4;
    g.add(loop);
  }
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 10), mat("#e07a3f"));
  h.position.y = 1.1;
  g.add(h);
  return g;
}

function oven(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 1.6), mat("#d7dbe0", { metalness: 0.3, roughness: 0.4 }));
  body.position.y = 0.9;
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.95),
    new THREE.MeshStandardMaterial({ color: "#3b1d0e", emissive: "#ff7a1a", emissiveIntensity: 0.6, transparent: true, opacity: 0.55 })
  );
  win.position.set(-0.2, 0.85, 0.81);
  win.name = "glow";
  const knob1 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16), mat("#30343a"));
  knob1.rotation.x = Math.PI / 2;
  knob1.position.set(1.0, 1.4, 0.82);
  const knob2 = knob1.clone();
  knob2.position.y = 1.1;
  const light = new THREE.PointLight("#ff8a3d", 1.4, 3);
  light.position.set(0, 0.8, 0.3);
  light.name = "ovenLight";
  g.add(body, win, knob1, knob2, light);
  return g;
}

function steamer(): THREE.Group {
  const g = new THREE.Group();
  const bamboo = mat("#d8b77a", { roughness: 0.85 });
  for (let i = 0; i < 2; i += 1) {
    const tier = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.42, 36, 1, true), mat("#d8b77a", { roughness: 0.85, side: THREE.DoubleSide }));
    tier.position.y = 0.21 + i * 0.44;
    g.add(tier);
  }
  const lid = new THREE.Mesh(new THREE.SphereGeometry(1.02, 36, 10, 0, TAU, 0, Math.PI / 5), bamboo);
  lid.position.y = 0.3;
  lid.name = "lid";
  g.add(lid);
  return g;
}

function blender(): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.5, 28), mat("#33373d"));
  base.position.y = 0.25;
  const jar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.48, 1.7, 28, 1, true),
    new THREE.MeshPhysicalMaterial({ color: "#dff1ff", transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide })
  );
  jar.position.y = 1.35;
  g.add(base, jar);
  return g;
}

function bubbleField(count: number, radius: number, color = "#ffffff"): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.7, roughness: 0.1 });
  const geo = new THREE.SphereGeometry(0.06, 10, 8);
  const rnd = seeded(count * 97 + Math.round(radius * 10));
  for (let i = 0; i < count; i += 1) {
    const b = new THREE.Mesh(geo, m);
    const a = rnd() * TAU;
    const r = Math.sqrt(rnd()) * radius;
    b.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    b.userData.phase = rnd();
    b.userData.speed = 0.6 + rnd() * 0.8;
    g.add(b);
  }
  return g;
}

// ---------- stage ----------

export function createStage(canvas: HTMLCanvasElement, opts: StageOptions): StageController {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power", preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const ambient = new THREE.HemisphereLight("#ffffff", "#b9a58c", 1.1);
  const key = new THREE.DirectionalLight("#fff4e0", 1.6);
  key.position.set(3, 6, 4);
  const rim = new THREE.DirectionalLight("#9ec5ff", 0.5);
  rim.position.set(-4, 3, -3);
  // Warm lamp over the counter. Strong at night (warm-lamp kitchen), faint by day.
  const lamp = new THREE.PointLight("#ffb45c", 0, 0, 1.6);
  lamp.position.set(-0.6, 3.4, 2.6);
  // Soft camera-side fill so dark metal (pan, knife) keeps readable edges.
  const fill = new THREE.DirectionalLight("#ffe2bf", 0);
  fill.position.set(0, 2.5, 6);
  scene.add(ambient, key, rim, lamp, fill);
  // Neutral room reflections: metals reflect something instead of black.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envTex;

  const root = new THREE.Group(); // rotated by dragging
  scene.add(root);
  const contact = new THREE.Mesh(
    new THREE.CircleGeometry(1.9, 48),
    new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.08 })
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = -0.16;
  root.add(contact);

  const content = new THREE.Group();
  root.add(content);

  const mode = opts.mode;
  let pieces = opts.pieces;
  const steps = opts.steps ?? [];
  let stepIndex = opts.step ?? 0;
  let dark = opts.dark;
  let sceneLight = opts.sceneLight || (opts.dark ? "#ffb45c" : "#fff1d6");
  const motion = opts.motion;
  const showLabels = opts.labels ?? mode === "ingredients";
  let updater: Updater = () => undefined;
  let stepStart = 0;
  let highlighted: number | null = null;
  const pieceNodes: THREE.Group[] = [];

  function applyTheme() {
    const warm = new THREE.Color(sceneLight);
    renderer.toneMappingExposure = dark ? 1 : 0.92;
    ambient.intensity = dark ? 0.9 : 0.95;
    ambient.color.set(dark ? "#ffe6c7" : "#ffffff");
    ambient.groundColor.set(dark ? "#4a3523" : "#b9a58c");
    key.color.set(dark ? "#ffd8a8" : "#fff4e0");
    key.intensity = dark ? 1.5 : 1.6;
    rim.color.set(dark ? "#ffc58a" : "#9ec5ff");
    rim.intensity = dark ? 0.7 : 0.5;
    lamp.color.copy(warm);
    lamp.intensity = dark ? 9 : 0;
    fill.color.copy(warm).lerp(new THREE.Color("#ffffff"), 0.5);
    fill.intensity = dark ? 0.9 : 0.45;
    scene.environmentIntensity = dark ? 0.55 : 0.12;
    (contact.material as THREE.MeshBasicMaterial).opacity = dark ? 0.22 : 0.13;
  }

  function frameCamera() {
    if (mode === "hero") {
      // Aim lower so the plate and orbiting ingredients sit in the upper part of
      // the hero canvas, which is the part visible on the first screen.
      camera.position.set(0, 3.6, 6.4);
      camera.lookAt(0, -0.75, 0);
    } else if (mode === "steps") {
      camera.position.set(0, 2.7, 4.1);
      camera.lookAt(0, 0.45, 0);
    } else {
      camera.position.set(0, 3.0, 4.6);
      camera.lookAt(0, 0.2, 0);
    }
  }

  // ----- ingredients: a ring of clusters on a board, sized by amount -----
  function buildIngredients() {
    clearGroup(content);
    pieceNodes.length = 0;
    content.add(board());
    const n = pieces.length;
    const cols = n <= 4 ? n : Math.ceil(n / 2);
    pieces.forEach((p, i) => {
      const g = pieceGroup(dark ? p : { ...p, color: dayTone(p.color) });
      const row = n <= 4 ? 0 : Math.floor(i / cols);
      const col = n <= 4 ? i : i % cols;
      const rowCount = n <= 4 ? n : row === 0 ? cols : n - cols;
      const spanX = Math.min(2.7, rowCount * 0.7);
      const x = rowCount === 1 ? 0 : -spanX / 2 + (col / (rowCount - 1)) * spanX;
      const z = n <= 4 ? 0 : row === 0 ? -0.45 : 0.5;
      const holder = new THREE.Group();
      holder.position.set(x, 0, z);
      holder.add(g);
      holder.userData.index = i;
      holder.userData.baseY = 0;
      if (showLabels) {
        // Only the selected ingredient gets a floating tag. Always-on tags used
        // to park 「소금」 on top of 「달걀」; the legend + picked chip already
        // name every piece.
        const s = labelSprite(p.name, dark);
        // Anchor the tag by its bottom edge, just above the top of this
        // ingredient, on its own axis. The old fixed offset (y >= 1.25, z 0.45)
        // floated 「소금」 into the empty top-right of the canvas.
        s.center.set(0.5, 0);
        const top = new THREE.Box3().setFromObject(g).max.y;
        s.position.set(0, (Number.isFinite(top) ? top : 0.4) + 0.08, 0);
        s.name = "label";
        s.visible = highlighted === i;
        (s.material as THREE.SpriteMaterial).depthTest = false;
        s.renderOrder = 10;
        holder.add(s);
      }
      content.add(holder);
      pieceNodes.push(holder);
    });
    updater = (t) => {
      pieceNodes.forEach((h, i) => {
        const lift = highlighted === i ? 0.25 + Math.sin(t * 6) * 0.05 : Math.sin(t * 1.6 + i) * 0.03;
        h.position.y = lift;
        h.children[0].rotation.y = t * 0.3 + i;
      });
    };
  }

  // ----- steps: one cooking station per step, driven by its action -----
  function stepPieces(plan: StepPlan | undefined): IngredientPiece[] {
    if (!plan) return pieces.slice(0, 3);
    const list = plan.pieces.map((i) => pieces[i]).filter(Boolean);
    return list.length > 0 ? list : pieces.slice(0, 3);
  }

  function buildStep() {
    clearGroup(content);
    pieceNodes.length = 0;
    const plan = steps[stepIndex];
    const action: CookAction = plan?.action ?? "prep";
    const items = stepPieces(plan).map((p) => ({ ...p, scale: Math.min(p.scale, 1.1) * 0.85 }));
    const nodes = items.map((p, i) => {
      const g = pieceGroup(p, stepIndex * 13 + i);
      content.add(g);
      return g;
    });
    const spread = (i: number, r = 0.45) => {
      const a = (i / Math.max(1, nodes.length)) * TAU;
      return [Math.cos(a) * r, Math.sin(a) * r] as const;
    };
    stepStart = clock.elapsedTime;

    const stove = () => {
      const b = burner();
      content.add(b);
      return b;
    };
    const flicker = (b: THREE.Object3D, t: number, strength = 1) => {
      b.children.forEach((c, i) => {
        if (c.name === "flame") c.scale.y = (0.7 + Math.sin(t * 14 + i * 1.7) * 0.3) * strength;
      });
    };

    switch (action) {
      case "cut": {
        content.add(board());
        // Spare bits on the side so the board does not look empty.
        const scraps = bubbleField(10, 0.55, "#d8b48a");
        scraps.position.set(0.95, 0.04, 0.55);
        scraps.scale.set(0.55, 0.25, 0.55);
        content.add(scraps);
        // Rocking chop: the blade tip stays on the food while the heel lifts and
        // drops. The old pose tilted the blade (tip high, off to the side) so the
        // knife looked like it floated above the board.
        const k = knife();
        k.position.set(KNIFE_TIP_X, 0, 0); // blade tip sits at the pivot origin
        const pivot = new THREE.Group();
        pivot.add(k);
        pivot.position.set(-0.75, 0.24, -0.05);
        pivot.rotation.y = 0.18;
        content.add(pivot);
        nodes.forEach((n, i) => n.position.set(-0.62 + i * 0.55, 0.02, -0.08 + (i % 2) * 0.12));
        updater = (t) => {
          const chop = Math.abs(Math.sin(t * 5));
          pivot.rotation.z = 0.03 + chop * 0.36;
          nodes.forEach((n, i) => {
            n.children.forEach((c, j) => {
              c.position.x += ((j - n.children.length / 2) * 0.05 * Math.min(1, t * 0.4) - c.position.x * 0.02) * 0.05;
            });
            n.position.y = 0.02;
            n.rotation.y = i * 0.6;
          });
        };
        break;
      }
      case "wash": {
        const b = bowl("#dceef7");
        content.add(b);
        const water = new THREE.Mesh(
          new THREE.CircleGeometry(0.85, 36),
          mat("#7fc4ea", { transparent: true, opacity: 0.55, roughness: 0.05 })
        );
        water.rotation.x = -Math.PI / 2;
        water.position.y = 0.62;
        content.add(water);
        const drops = bubbleField(16, 0.7, "#bfe6ff");
        drops.position.y = 0.6;
        content.add(drops);
        updater = (t) => {
          nodes.forEach((n, i) => {
            const [x, z] = spread(i, 0.35);
            n.position.set(x + Math.sin(t * 1.5 + i) * 0.08, 0.5 + Math.sin(t * 2.4 + i) * 0.06, z);
            n.rotation.y = t * 0.6 + i;
          });
          drops.children.forEach((d) => {
            const p = ((t * d.userData.speed + d.userData.phase) % 1) as number;
            d.position.y = p * 0.9;
            d.scale.setScalar(1 - p);
          });
        };
        break;
      }
      case "mix":
      case "marinate": {
        content.add(bowl());
        const w = whisk();
        content.add(w);
        const dust = action === "marinate" ? bubbleField(24, 0.6, "#c4442f") : null;
        if (dust) content.add(dust);
        updater = (t) => {
          nodes.forEach((n, i) => {
            const a = t * 2.2 + (i / Math.max(1, nodes.length)) * TAU;
            // Small orbit, higher in the bowl; keepInsideBowl then corrects any
            // frame where a large piece (egg cluster) would poke through the wall.
            n.position.set(Math.cos(a) * 0.16, 0.42 + Math.sin(t * 3 + i) * 0.04, Math.sin(a) * 0.16);
            n.rotation.y = -a;
            keepInsideBowl(n, content);
          });
          w.position.set(Math.cos(t * 3) * 0.15, 0.3, Math.sin(t * 3) * 0.15);
          w.rotation.z = Math.sin(t * 3) * 0.25;
          if (dust) {
            dust.children.forEach((d) => {
              const p = ((t * 0.5 * d.userData.speed + d.userData.phase) % 1) as number;
              d.position.y = 1.8 - p * 1.4;
              d.scale.setScalar(0.5);
            });
          }
        };
        break;
      }
      case "boil":
      case "simmer": {
        const b = stove();
        const p = pot();
        content.add(p);
        const bubbles = bubbleField(action === "boil" ? 30 : 12, 0.8);
        bubbles.position.y = 0.78;
        content.add(bubbles);
        const steam = bubbleField(10, 0.6, "#ffffff");
        steam.position.y = 1;
        content.add(steam);
        const speed = action === "boil" ? 2.2 : 0.8;
        updater = (t) => {
          flicker(b, t, action === "boil" ? 1.2 : 0.7);
          nodes.forEach((n, i) => {
            const a = t * 0.4 * speed + (i / Math.max(1, nodes.length)) * TAU;
            n.position.set(Math.cos(a) * 0.45, 0.72 + Math.sin(t * speed * 2 + i) * 0.05, Math.sin(a) * 0.45);
            n.rotation.y = a;
          });
          bubbles.children.forEach((d) => {
            const q = ((t * speed * d.userData.speed + d.userData.phase) % 1) as number;
            d.position.y = q * 0.08;
            d.scale.setScalar(Math.sin(q * Math.PI) * 1.2);
          });
          steam.children.forEach((d) => {
            const q = ((t * 0.35 * d.userData.speed + d.userData.phase) % 1) as number;
            d.position.y = q * 1.6;
            d.scale.setScalar(1 + q * 3);
            ((d as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 0.35 * (1 - q);
          });
        };
        break;
      }
      case "fry":
      case "grill": {
        const b = stove();
        const pn = pan();
        content.add(pn);
        if (action === "grill") {
          for (let i = -3; i <= 3; i += 1) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.03, 0.04), mat("#1c1d20", { metalness: 0.6 }));
            bar.position.set(0, 0.13, i * 0.26);
            content.add(bar);
          }
        }
        updater = (t) => {
          flicker(b, t, 1.1);
          const toss = action === "fry" ? Math.max(0, Math.sin(t * 3.2)) : 0;
          pn.rotation.z = toss * 0.12;
          nodes.forEach((n, i) => {
            const [x, z] = spread(i, 0.45);
            const phase = Math.max(0, Math.sin(t * 3.2 - i * 0.4));
            n.position.set(x, 0.14 + (action === "fry" ? phase * 0.7 : 0), z);
            n.rotation.x = action === "fry" ? phase * Math.PI : 0;
            if (action === "grill") n.rotation.y = Math.floor(t / 2 + i) % 2 === 0 ? 0 : Math.PI;
          });
        };
        break;
      }
      case "bake": {
        const o = oven();
        o.position.z = -0.4;
        content.add(o);
        const tray = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.9), mat("#6b6f75", { metalness: 0.6 }));
        tray.position.set(-0.2, 0.55, -0.2);
        content.add(tray);
        updater = (t) => {
          const glow = o.getObjectByName("glow") as THREE.Mesh | undefined;
          if (glow) (glow.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 + Math.sin(t * 2.5) * 0.25;
          const light = o.getObjectByName("ovenLight") as THREE.PointLight | undefined;
          if (light) light.intensity = 1.1 + Math.sin(t * 2.5) * 0.4;
          nodes.forEach((n, i) => {
            n.position.set(-0.75 + i * 0.5, 0.62, -0.2);
            n.scale.setScalar((n.userData.piece as IngredientPiece).scale * (1 + Math.sin(t * 1.4 + i) * 0.04));
          });
        };
        break;
      }
      case "steam": {
        const b = stove();
        const s = steamer();
        content.add(s);
        const puffs = bubbleField(14, 0.7, "#ffffff");
        puffs.position.y = 0.9;
        content.add(puffs);
        updater = (t) => {
          flicker(b, t, 0.9);
          const lid = s.getObjectByName("lid");
          if (lid) lid.position.y = 0.88 + Math.max(0, Math.sin(t * 2)) * 0.12;
          nodes.forEach((n, i) => {
            const [x, z] = spread(i, 0.45);
            n.position.set(x, 0.48, z);
          });
          puffs.children.forEach((d) => {
            const q = ((t * 0.4 * d.userData.speed + d.userData.phase) % 1) as number;
            d.position.y = q * 1.8;
            d.scale.setScalar(1.2 + q * 3.5);
            ((d as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 0.4 * (1 - q);
          });
        };
        break;
      }
      case "blend": {
        const bl = blender();
        content.add(bl);
        updater = (t) => {
          nodes.forEach((n, i) => {
            const a = t * 8 + (i / Math.max(1, nodes.length)) * TAU;
            const r = 0.3 + 0.08 * Math.sin(t * 3 + i);
            n.position.set(Math.cos(a) * r, 0.75 + ((t * 0.9 + i * 0.3) % 1) * 0.9, Math.sin(a) * r);
            n.scale.setScalar((n.userData.piece as IngredientPiece).scale * 0.55);
            n.rotation.y = a;
          });
        };
        break;
      }
      case "plate":
      case "rest": {
        content.add(plate());
        const sparkle = action === "plate" ? bubbleField(12, 1, "#ffe08a") : null;
        if (sparkle) content.add(sparkle);
        updater = (t) => {
          nodes.forEach((n, i) => {
            const [x, z] = spread(i, nodes.length === 1 ? 0 : 0.4);
            const local = Math.max(0, Math.min(1, t * 1.2 - i * 0.35));
            const ease = 1 - Math.pow(1 - local, 3);
            n.position.set(x, 0.12 + (1 - ease) * 1.8, z);
            n.rotation.y = action === "rest" ? 0 : (1 - ease) * TAU;
          });
          if (sparkle) {
            sparkle.children.forEach((d) => {
              const q = ((t * 0.5 * d.userData.speed + d.userData.phase) % 1) as number;
              d.position.y = 0.3 + q * 1.2;
              d.scale.setScalar(Math.sin(q * Math.PI) * 0.8);
            });
          }
          content.rotation.y = action === "rest" ? t * 0.15 : 0;
        };
        break;
      }
      default: {
        // Prep used to be an empty board; show a mixing bowl + whisk so the
        // demo still looks like cooking when a step falls through.
        const b = bowl("#f3efe6", 0.9);
        content.add(b);
        const w = whisk();
        w.position.set(0.85, 0.15, 0.2);
        w.rotation.z = -0.4;
        content.add(w);
        updater = (t) => {
          nodes.forEach((n, i) => {
            const [x, z] = spread(i, 0.35);
            n.position.set(x, 0.55 + Math.sin(t * 2.2 + i) * 0.06, z);
            n.rotation.y = t * 0.7 + i;
            n.scale.setScalar((n.userData.piece as IngredientPiece)?.scale * 0.7 || 0.7);
          });
          w.rotation.y = t * 3;
          w.position.y = 0.2 + Math.abs(Math.sin(t * 4)) * 0.15;
        };
      }
    }
  }

  // ----- hero: tokens orbit a plate; tap one and it flies onto the plate and stays -----
  // Placement only changes on a tap (tap again to take it back). There is no idle
  // demo or timer that moves pieces on or off the plate by itself.
  type Token = { node: THREE.Group; name: string; onPlate: boolean; fly: number; from: THREE.Vector3; order: number; born: number; dying: number };
  const tokens: Token[] = [];
  const ring = new THREE.Group();
  let heroPlate: THREE.Group | null = null;
  let placeCounter = 0;
  const initialPlaced = opts.placed ?? [];

  function platedTokens(): Token[] {
    return tokens.filter((k) => k.onPlate && k.dying === 0).sort((a, b) => a.order - b.order);
  }

  function notifyPlaced() {
    opts.onPlacedChange?.(platedTokens().map((k) => k.name));
  }

  function buildHero() {
    clearGroup(content);
    tokens.length = 0;
    ring.clear();
    heroPlate = plate(1.15);
    content.add(heroPlate, ring);
    syncTokens(pieces, true);
    if (!motion) tokens.forEach((k) => (k.born = -10));
    updater = (t, dt) => {
      ring.rotation.y += dt * 0.25;
      const plated = platedTokens();
      const slots = plateSlots(plated.length);
      const spin = heroPlate ? heroPlate.rotation.y : 0;
      tokens.forEach((k, i) => {
        const ringCount = Math.max(1, tokens.length);
        const a = (i / ringCount) * TAU;
        const ringPos = new THREE.Vector3(Math.cos(a) * 2.3, 0.35 + Math.sin(t * 1.8 + i) * 0.12, Math.sin(a) * 2.3);
        // convert ring position into content space
        ringPos.applyAxisAngle(new THREE.Vector3(0, 1, 0), ring.rotation.y);
        const slot = slots[plated.indexOf(k)];
        // Plated pieces ride along with the slowly turning plate.
        const platePos = slot
          ? new THREE.Vector3(slot.x, 0.14, slot.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), spin)
          : ringPos;
        const target = k.onPlate ? platePos : ringPos;
        if (!motion) k.fly = 1;
        if (k.fly < 1) {
          k.fly = Math.min(1, k.fly + dt * 1.6);
          const e = 1 - Math.pow(1 - k.fly, 3);
          k.node.position.lerpVectors(k.from, target, e);
          k.node.position.y += Math.sin(e * Math.PI) * 1.4;
          k.node.rotation.y += dt * 8;
        } else if (!motion) {
          k.node.position.copy(target);
        } else {
          k.node.position.lerp(target, Math.min(1, dt * 6));
          k.node.rotation.y += dt * (k.onPlate ? 0.15 : 0.8);
        }
        const age = t - k.born;
        let s = Math.min(1, age * 2.5);
        if (k.dying > 0) s = Math.max(0, 1 - (t - k.dying) * 3);
        const base = (k.node.userData.piece as IngredientPiece).scale * (k.onPlate && slot ? slot.scale : 1);
        k.node.scale.setScalar(base * (s < 1 ? 1 - Math.pow(1 - s, 3) : 1));
      });
      for (let i = tokens.length - 1; i >= 0; i -= 1) {
        if (tokens[i].dying > 0 && t - tokens[i].dying > 0.4) {
          content.remove(tokens[i].node);
          disposeTree(tokens[i].node);
          tokens.splice(i, 1);
        }
      }
      if (heroPlate && motion) heroPlate.rotation.y += dt * 0.15;
    };
  }

  function flyToken(k: Token) {
    k.from = k.node.position.clone();
    k.onPlate = !k.onPlate;
    if (k.onPlate) k.order = (placeCounter += 1);
    k.fly = motion ? 0 : 1;
    notifyPlaced();
  }

  function syncTokens(next: IngredientPiece[], initial = false) {
    const t = clock.elapsedTime;
    const names = new Set(next.map((p) => p.name));
    let removedPlated = false;
    tokens.forEach((k) => {
      if (!names.has(k.name) && k.dying === 0) {
        k.dying = t;
        if (k.onPlate) removedPlated = true;
      }
    });
    next.forEach((p) => {
      if (tokens.some((k) => k.name === p.name && k.dying === 0)) return;
      const node = pieceGroup({ ...p, scale: Math.max(0.75, Math.min(1.1, p.scale)) });
      node.userData.tokenName = p.name;
      // New ingredients drop in from above: that is the input feedback.
      node.position.set(0, initial ? 0.4 : 3.2, 0);
      content.add(node);
      const placedAt = initial ? initialPlaced.indexOf(p.name) : -1;
      tokens.push({
        node,
        name: p.name,
        onPlate: placedAt >= 0,
        fly: initial || !motion ? 1 : 0,
        from: node.position.clone(),
        order: placedAt >= 0 ? placedAt + 1 : 0,
        born: t,
        dying: 0,
      });
    });
    if (initial) placeCounter = initialPlaced.length;
    if (removedPlated) notifyPlaced();
  }

  // ----- interaction -----
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let dragging = false;
  let moved = 0;
  let lastX = 0;
  let lastY = 0;
  let targetRotY = mode === "hero" ? 0 : -0.25;
  let targetRotX = 0;

  function pick(clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(content.children, true);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && o !== content) {
        if (mode === "ingredients" && typeof o.userData.index === "number") {
          highlighted = o.userData.index;
          opts.onPick?.(o.userData.index);
          requestRender();
          return;
        }
        if (mode === "hero" && typeof o.userData.tokenName === "string") {
          const tk = tokens.find((k) => k.node === o);
          if (tk) {
            flyToken(tk);
            opts.onPick?.(pieces.findIndex((p) => p.name === tk.name));
            requestRender();
          }
          return;
        }
        o = o.parent;
      }
    }
  }

  function onDown(e: PointerEvent) {
    dragging = true;
    moved = 0;
    lastX = e.clientX;
    lastY = e.clientY;
  }
  function onMove(e: PointerEvent) {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6 && Math.abs(dx) >= Math.abs(dy) * 0.6) {
      targetRotY += dx * 0.012;
      targetRotX = Math.max(-0.35, Math.min(0.45, targetRotX + dy * 0.004));
      requestRender();
    }
  }
  function onUp(e: PointerEvent) {
    if (dragging && moved <= 6) pick(e.clientX, e.clientY);
    dragging = false;
  }
  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);

  // ----- loop -----
  const clock = new THREE.Clock();
  let raf = 0;
  let visible = true;
  let disposed = false;

  function resize() {
    const parent = canvas.parentElement;
    const w = Math.max(1, parent?.clientWidth ?? canvas.clientWidth);
    const h = Math.max(1, parent?.clientHeight ?? canvas.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Narrow screens: step back a little so the whole station fits.
    camera.zoom = w < 420 ? 0.82 : 1;
    camera.updateProjectionMatrix();
    requestRender();
  }

  function renderFrame(dt: number) {
    root.rotation.y += (targetRotY - root.rotation.y) * Math.min(1, dt * 8 || 1);
    root.rotation.x += (targetRotX - root.rotation.x) * Math.min(1, dt * 8 || 1);
    // Reduced motion: hold a representative pose instead of animating.
    const local = motion ? clock.elapsedTime - stepStart : 1.6;
    updater(motion ? local : 1.6, motion ? dt : 0.016);
    renderer.render(scene, camera);
  }

  function tick() {
    raf = 0;
    if (disposed) return;
    const dt = Math.min(0.05, clock.getDelta());
    renderFrame(dt);
    if (motion && visible && !document.hidden) raf = requestAnimationFrame(tick);
  }

  function requestRender() {
    if (disposed || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (motion) {
        tick();
      } else {
        clock.getDelta();
        // A few frames let damped drag rotation settle.
        for (let i = 0; i < 1; i += 1) renderFrame(0.2);
        if (Math.abs(targetRotY - root.rotation.y) > 0.002 || Math.abs(targetRotX - root.rotation.x) > 0.002) requestRender();
      }
    });
  }

  const ro = new ResizeObserver(resize);
  if (canvas.parentElement) ro.observe(canvas.parentElement);
  const io = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible) requestRender();
  });
  io.observe(canvas);
  const onVis = () => {
    if (!document.hidden) requestRender();
  };
  document.addEventListener("visibilitychange", onVis);

  function build() {
    frameCamera();
    if (mode === "hero") buildHero();
    else if (mode === "steps") buildStep();
    else buildIngredients();
  }

  applyTheme();
  build();
  resize();

  return {
    setStep(index) {
      if (mode !== "steps") return;
      stepIndex = Math.max(0, Math.min(steps.length - 1, index));
      buildStep();
      requestRender();
    },
    setPieces(next) {
      pieces = next;
      if (mode === "hero") syncTokens(next);
      else build();
      requestRender();
    },
    setDark(next, light) {
      if (dark === next && (!light || light === sceneLight)) return;
      dark = next;
      if (light) sceneLight = light;
      applyTheme();
      if (mode === "ingredients") buildIngredients();
      requestRender();
    },
    highlight(index) {
      highlighted = index;
      pieceNodes.forEach((h, i) => {
        const lab = h.getObjectByName("label");
        if (lab) lab.visible = highlighted === i;
      });
      requestRender();
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      disposeTree(scene);
      envTex.dispose();
      renderer.dispose();
    },
  };

}
