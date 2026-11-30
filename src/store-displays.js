import * as THREE from 'three';

// Shared unit geometries — zero per-part allocations, auto-merged by batchStaticMeshes
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const UNIT_CONE = new THREE.ConeGeometry(0.5, 1, 14);
const UNIT_SPHERE = new THREE.SphereGeometry(0.5, 12, 10);
const UNIT_TORUS = new THREE.TorusGeometry(0.5, 0.12, 8, 18);
const UNIT_OCT = new THREE.OctahedronGeometry(0.5, 0);

const storeCanvasCache = new Map();

function fillGradient(ctx, x0, y0, x1, y1, stops, fallbackColor) {
  if (typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [offset, color] of stops) grad.addColorStop(offset, color);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = fallbackColor;
  }
}

function makeStoreScreenMat(key, w, h, draw, emissiveIntensity = 0.65) {
  let cached = storeCanvasCache.get(key);
  if (!cached) {
    let tex = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext?.('2d');
      if (ctx?.fillRect) {
        draw(ctx, w, h);
      }
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    cached = new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : 0x203240,
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: tex ? emissiveIntensity : 0.25,
      roughness: 0.22,
      metalness: 0.1,
    });
    storeCanvasCache.set(key, cached);
  }
  return cached;
}

let cachedPalette = null;
export function getStorePalette() {
  if (cachedPalette) return cachedPalette;
  const std = (color, roughness = 0.35, metalness = 0.2, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  cachedPalette = {
    black: std(0x181c20, 0.32, 0.25),
    matteBlack: std(0x22262b, 0.68, 0.08),
    white: std(0xf5f5f2, 0.42, 0.05),
    cream: std(0xeae1cf, 0.55, 0.04),
    silver: std(0xcfd6dd, 0.22, 0.85),
    chrome: std(0xe4eaef, 0.12, 0.92),
    darkSteel: std(0x3a434d, 0.32, 0.72),
    gold: std(0xd8b15f, 0.22, 0.85),
    roseGold: std(0xd48c70, 0.24, 0.82),
    birch: std(0xd8bc91, 0.62, 0.04),
    walnut: std(0x523726, 0.55, 0.08),
    red: std(0xc92f2f, 0.4, 0.1),
    crimson: std(0x8e1f2d, 0.45, 0.15),
    hermesOrange: std(0xe86c2c, 0.42, 0.08),
    cobalt: std(0x1f4fb8, 0.42, 0.15),
    navy: std(0x1b2b45, 0.52, 0.12),
    emerald: std(0x165b45, 0.38, 0.18),
    tiffany: std(0x58c7b8, 0.35, 0.18),
    pink: std(0xe87fa0, 0.35, 0.12),
    yellow: std(0xf2c94c, 0.38, 0.1),
    bun: std(0xc98a42, 0.68, 0.02),
    patty: std(0x4a281c, 0.8, 0.04),
    lettuce: std(0x529e44, 0.7, 0.02),
    tomato: std(0xc93b2b, 0.45, 0.04),
    cheese: std(0xf5be38, 0.45, 0.05),
    salmon: std(0xf28258, 0.32, 0.06),
    tuna: std(0xb82d38, 0.32, 0.08),
    rice: std(0xf7f5ef, 0.62, 0.02),
    matcha: std(0x4a8f45, 0.52, 0.05),
    matchaDark: std(0x28542a, 0.55, 0.08),
    waffle: std(0xbf8647, 0.72, 0.02),
    popcorn: std(0xf5d77f, 0.78, 0.02),
    chocolate: std(0x3b2418, 0.5, 0.05),
    wineRed: std(0x4f0e1c, 0.18, 0.2),
    champagneLiq: std(0xe0b96c, 0.18, 0.25, { emissive: 0x6b4b12, emissiveIntensity: 0.25 }),
    amberGlass: std(0xd99b42, 0.2, 0.15, { emissive: 0x5c3605, emissiveIntensity: 0.18 }),
    clearGlass: new THREE.MeshPhysicalMaterial({
      color: 0xdff4fa,
      roughness: 0.06,
      metalness: 0.1,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
    darkLens: std(0x0b1016, 0.08, 0.75),
    neonBlue: std(0x4fd2ff, 0.2, 0.1, { emissive: 0x24b4ff, emissiveIntensity: 1.1 }),
    neonPink: std(0xff74b8, 0.2, 0.1, { emissive: 0xff3b93, emissiveIntensity: 1.0 }),
    warmLed: std(0xfff1d6, 0.25, 0.05, { emissive: 0xffd185, emissiveIntensity: 0.95 }),
    emeraldGlow: std(0x4ee8b8, 0.25, 0.1, { emissive: 0x24c78d, emissiveIntensity: 0.95 }),
    diamond: std(0xeef9ff, 0.05, 0.2, { emissive: 0x9de4ff, emissiveIntensity: 0.6 }),
  };
  return cachedPalette;
}

function addPart(parent, name, geo, size, pos, mat, rot = null) {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.scale.set(...size);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}

function makeGroup(parent, name, pos, rotY = 0, scale = 1) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...pos);
  g.rotation.y = rotY;
  if (scale !== 1) g.scale.setScalar(scale);
  parent.add(g);
  return g;
}

function makeInteractivePod(parent, name, size, pos, mat, info, pickables) {
  const mesh = addPart(parent, name, UNIT_BOX, size, pos, mat);
  if (info) {
    mesh.userData = { ...mesh.userData, ...info };
    pickables?.push(mesh);
  }
  return mesh;
}

// ---------- Individual Crafted 3D Merchandise Models ----------

function addLuxuryHandbag(parent, name, pos, rotY, bagMat, hardwareMat, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Bag_body', UNIT_BOX, [0.34, 0.24, 0.14], [0, 0.12, 0], bagMat);
  addPart(g, 'Bag_flap', UNIT_BOX, [0.345, 0.13, 0.148], [0, 0.185, 0.008], bagMat);
  addPart(g, 'Bag_clasp', UNIT_BOX, [0.06, 0.045, 0.025], [0, 0.15, 0.082], hardwareMat);
  addPart(g, 'Bag_handle', UNIT_TORUS, [0.11, 0.1, 0.14], [0, 0.24, 0], hardwareMat);
  return g;
}

function addPerfumeBottle(parent, name, pos, pal, liquidMat, capMat, scale = 1) {
  const g = makeGroup(parent, name, pos, 0, scale);
  addPart(g, 'Perfume_glass', UNIT_BOX, [0.16, 0.22, 0.1], [0, 0.11, 0], pal.clearGlass);
  addPart(g, 'Perfume_liquid', UNIT_BOX, [0.13, 0.17, 0.075], [0, 0.105, 0], liquidMat);
  addPart(g, 'Perfume_label', UNIT_BOX, [0.095, 0.1, 0.008], [0, 0.11, 0.049], pal.white);
  addPart(g, 'Perfume_neck', UNIT_CYL, [0.042, 0.045, 0.042], [0, 0.24, 0], capMat);
  addPart(g, 'Perfume_cap', UNIT_BOX, [0.095, 0.065, 0.075], [0, 0.295, 0], pal.clearGlass);
  return g;
}

function addMannequinBust(parent, name, pos, rotY, outfitMat, accentMat, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Mannequin_base', UNIT_CYL, [0.34, 0.03, 0.34], [0, 0.015, 0], pal.gold);
  addPart(g, 'Mannequin_pole', UNIT_CYL, [0.032, 0.85, 0.032], [0, 0.44, 0], pal.chrome);
  addPart(g, 'Mannequin_hips', UNIT_CYL, [0.24, 0.18, 0.17], [0, 0.92, 0], outfitMat);
  addPart(g, 'Mannequin_torso', UNIT_CYL, [0.3, 0.38, 0.2], [0, 1.18, 0], outfitMat);
  addPart(g, 'Mannequin_lapel_L', UNIT_BOX, [0.09, 0.26, 0.04], [-0.07, 1.24, 0.095], accentMat, [0, 0, -0.25]);
  addPart(g, 'Mannequin_lapel_R', UNIT_BOX, [0.09, 0.26, 0.04], [0.07, 1.24, 0.095], accentMat, [0, 0, 0.25]);
  addPart(g, 'Mannequin_neck', UNIT_CYL, [0.09, 0.12, 0.09], [0, 1.43, 0], pal.cream);
  addPart(g, 'Mannequin_head', UNIT_SPHERE, [0.16, 0.2, 0.17], [0, 1.56, 0], pal.cream);
  return g;
}

function addLuxuryWatch(parent, name, pos, rotY, metalMat, dialMat, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Watch_cushion', UNIT_BOX, [0.14, 0.18, 0.12], [0, 0.1, 0], pal.matteBlack, [-0.25, 0, 0]);
  addPart(g, 'Watch_strap_top', UNIT_BOX, [0.09, 0.12, 0.025], [0, 0.2, -0.02], metalMat, [-0.25, 0, 0]);
  addPart(g, 'Watch_case', UNIT_CYL, [0.15, 0.042, 0.15], [0, 0.13, 0.045], metalMat, [Math.PI / 2 - 0.25, 0, 0]);
  addPart(g, 'Watch_bezel', UNIT_TORUS, [0.135, 0.135, 0.12], [0, 0.135, 0.06], pal.gold, [-0.25, 0, 0]);
  addPart(g, 'Watch_dial', UNIT_CYL, [0.115, 0.015, 0.115], [0, 0.135, 0.062], dialMat, [Math.PI / 2 - 0.25, 0, 0]);
  addPart(g, 'Watch_crown', UNIT_CYL, [0.026, 0.03, 0.026], [0.085, 0.135, 0.045], pal.gold, [0, 0, Math.PI / 2]);
  return g;
}

function addRingDisplay(parent, name, pos, gemMat, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, 0, scale);
  addPart(g, 'Ring_cone', UNIT_CONE, [0.1, 0.14, 0.1], [0, 0.07, 0], pal.matteBlack);
  addPart(g, 'Ring_band', UNIT_TORUS, [0.068, 0.068, 0.16], [0, 0.13, 0], pal.gold, [0.35, 0, 0]);
  addPart(g, 'Ring_gem', UNIT_OCT, [0.045, 0.052, 0.045], [0, 0.175, 0.02], gemMat);
  return g;
}

function addSunglasses(parent, name, pos, rotY, frameMat, lensMat, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Glass_plinth', UNIT_CYL, [0.12, 0.04, 0.12], [0, 0.02, 0], pal.silver);
  addPart(g, 'Lens_L', UNIT_BOX, [0.12, 0.072, 0.018], [-0.075, 0.09, 0.04], lensMat);
  addPart(g, 'Lens_R', UNIT_BOX, [0.12, 0.072, 0.018], [0.075, 0.09, 0.04], lensMat);
  addPart(g, 'Frame_top', UNIT_BOX, [0.29, 0.018, 0.024], [0, 0.125, 0.04], frameMat);
  addPart(g, 'Bridge', UNIT_BOX, [0.036, 0.018, 0.022], [0, 0.1, 0.04], frameMat);
  addPart(g, 'Temple_L', UNIT_BOX, [0.016, 0.018, 0.22], [-0.14, 0.1, -0.06], frameMat);
  addPart(g, 'Temple_R', UNIT_BOX, [0.016, 0.018, 0.22], [0.14, 0.1, -0.06], frameMat);
  return g;
}

function addSneaker(parent, name, pos, rotY, upperMat, swooshMat, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Shoe_sole', UNIT_BOX, [0.36, 0.055, 0.14], [0, 0.028, 0], pal.white);
  addPart(g, 'Shoe_air_pod', UNIT_BOX, [0.09, 0.028, 0.144], [-0.09, 0.032, 0], pal.neonBlue);
  addPart(g, 'Shoe_upper', UNIT_BOX, [0.28, 0.085, 0.126], [-0.02, 0.09, 0], upperMat);
  addPart(g, 'Shoe_toebox', UNIT_SPHERE, [0.14, 0.075, 0.126], [0.11, 0.08, 0], upperMat);
  addPart(g, 'Shoe_heel', UNIT_BOX, [0.1, 0.135, 0.128], [-0.12, 0.12, 0], upperMat);
  addPart(g, 'Shoe_tongue', UNIT_BOX, [0.07, 0.075, 0.095], [0.01, 0.145, 0], swooshMat, [0, 0, -0.35]);
  addPart(g, 'Shoe_swoosh_F', UNIT_BOX, [0.16, 0.032, 0.01], [-0.01, 0.095, 0.065], swooshMat, [0, 0, 0.14]);
  addPart(g, 'Shoe_swoosh_B', UNIT_BOX, [0.16, 0.032, 0.01], [-0.01, 0.095, -0.065], swooshMat, [0, 0, 0.14]);
  return g;
}

function addClothingRack(parent, name, pos, rotY, width, garmentMats, pal) {
  const g = makeGroup(parent, name, pos, rotY);
  addPart(g, 'Rack_base_L', UNIT_BOX, [0.06, 0.05, 0.56], [-width / 2, 0.025, 0], pal.chrome);
  addPart(g, 'Rack_base_R', UNIT_BOX, [0.06, 0.05, 0.56], [width / 2, 0.025, 0], pal.chrome);
  addPart(g, 'Rack_post_L', UNIT_CYL, [0.04, 1.55, 0.04], [-width / 2, 0.78, 0], pal.chrome);
  addPart(g, 'Rack_post_R', UNIT_CYL, [0.04, 1.55, 0.04], [width / 2, 0.78, 0], pal.chrome);
  addPart(g, 'Rack_bar', UNIT_CYL, [0.035, width + 0.06, 0.035], [0, 1.54, 0], pal.chrome, [0, 0, Math.PI / 2]);
  const count = garmentMats.length;
  for (let i = 0; i < count; i++) {
    const gx = -width * 0.36 + (i / Math.max(1, count - 1)) * (width * 0.72);
    const gm = garmentMats[i];
    addPart(g, `Garment_hanger_${i}`, UNIT_CYL, [0.015, 0.14, 0.015], [gx, 1.48, 0], pal.chrome);
    addPart(g, `Garment_body_${i}`, UNIT_BOX, [0.11, 0.72, 0.42], [gx, 1.08, 0], gm);
    addPart(g, `Garment_collar_${i}`, UNIT_BOX, [0.12, 0.08, 0.18], [gx, 1.42, 0], pal.white);
  }
  return g;
}

function addCosmeticSet(parent, name, pos, primaryMat, pal) {
  const g = makeGroup(parent, name, pos);
  // 3 lipsticks
  for (const [i, lmat] of [pal.crimson, pal.pink, pal.hermesOrange].entries()) {
    const lx = -0.18 + i * 0.075;
    addPart(g, `Lip_case_${i}`, UNIT_CYL, [0.032, 0.08, 0.032], [lx, 0.04, 0.12], pal.black);
    addPart(g, `Lip_gold_${i}`, UNIT_CYL, [0.028, 0.025, 0.028], [lx, 0.09, 0.12], pal.gold);
    addPart(g, `Lip_tip_${i}`, UNIT_CONE, [0.024, 0.045, 0.024], [lx, 0.125, 0.12], lmat);
  }
  // Serum dropper bottle
  addPart(g, 'Serum_body', UNIT_CYL, [0.085, 0.14, 0.085], [0.08, 0.07, -0.04], primaryMat);
  addPart(g, 'Serum_cap', UNIT_CYL, [0.04, 0.06, 0.04], [0.08, 0.17, -0.04], pal.gold);
  // Cushion compact & Cream jar
  addPart(g, 'Cream_jar', UNIT_CYL, [0.11, 0.075, 0.11], [0.22, 0.038, 0.06], pal.white);
  addPart(g, 'Cream_lid', UNIT_CYL, [0.112, 0.025, 0.112], [0.22, 0.085, 0.06], pal.gold);
  addPart(g, 'Compact_case', UNIT_CYL, [0.1, 0.032, 0.1], [-0.08, 0.016, -0.08], pal.pink);
  return g;
}

function addLaptop(parent, name, pos, rotY, bodyMat, screenMat, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Laptop_base', UNIT_BOX, [0.46, 0.02, 0.32], [0, 0.01, 0], bodyMat);
  addPart(g, 'Laptop_keys', UNIT_BOX, [0.4, 0.008, 0.14], [0, 0.021, -0.05], pal.black);
  addPart(g, 'Laptop_trackpad', UNIT_BOX, [0.14, 0.008, 0.09], [0, 0.021, 0.09], pal.darkSteel);
  addPart(g, 'Laptop_lid', UNIT_BOX, [0.46, 0.3, 0.014], [0, 0.155, -0.2], bodyMat, [-0.28, 0, 0]);
  addPart(g, 'Laptop_screen', UNIT_BOX, [0.43, 0.27, 0.006], [0, 0.155, -0.193], screenMat, [-0.28, 0, 0]);
  return g;
}

function addSmartphone(parent, name, pos, rotY, bodyMat, screenMat, pal, foldable = false) {
  const g = makeGroup(parent, name, pos, rotY);
  addPart(g, 'Phone_stand', UNIT_CYL, [0.12, 0.02, 0.12], [0, 0.01, 0], pal.darkSteel);
  if (foldable) {
    addPart(g, 'Fold_hinge', UNIT_CYL, [0.02, 0.22, 0.02], [0, 0.14, -0.01], pal.silver);
    addPart(g, 'Fold_wing_L', UNIT_BOX, [0.11, 0.22, 0.012], [-0.055, 0.14, 0.025], bodyMat, [0, 0.45, 0]);
    addPart(g, 'Fold_scr_L', UNIT_BOX, [0.1, 0.205, 0.005], [-0.052, 0.14, 0.032], screenMat, [0, 0.45, 0]);
    addPart(g, 'Fold_wing_R', UNIT_BOX, [0.11, 0.22, 0.012], [0.055, 0.14, 0.025], bodyMat, [0, -0.45, 0]);
    addPart(g, 'Fold_scr_R', UNIT_BOX, [0.1, 0.205, 0.005], [0.052, 0.14, 0.032], screenMat, [0, -0.45, 0]);
  } else {
    addPart(g, 'Phone_frame', UNIT_BOX, [0.13, 0.24, 0.014], [0, 0.14, 0], bodyMat, [-0.22, 0, 0]);
    addPart(g, 'Phone_screen', UNIT_BOX, [0.118, 0.225, 0.005], [0, 0.14, 0.008], screenMat, [-0.22, 0, 0]);
  }
  return g;
}

function addHeadphonesStand(parent, name, pos, rotY, cupMat, pal) {
  const g = makeGroup(parent, name, pos, rotY);
  addPart(g, 'HP_base', UNIT_CYL, [0.14, 0.02, 0.14], [0, 0.01, 0], pal.darkSteel);
  addPart(g, 'HP_post', UNIT_CYL, [0.022, 0.34, 0.022], [0, 0.18, -0.02], pal.silver);
  addPart(g, 'HP_band', UNIT_TORUS, [0.17, 0.17, 0.08], [0, 0.28, 0], cupMat, [0, 0, Math.PI / 2]);
  addPart(g, 'HP_cup_L', UNIT_CYL, [0.095, 0.045, 0.11], [-0.1, 0.2, 0], cupMat, [0, 0, Math.PI / 2]);
  addPart(g, 'HP_cup_R', UNIT_CYL, [0.095, 0.045, 0.11], [0.1, 0.2, 0], cupMat, [0, 0, Math.PI / 2]);
  return g;
}

function addPS5Console(parent, name, pos, rotY, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'PS5_base', UNIT_CYL, [0.22, 0.022, 0.28], [0, 0.011, 0], pal.black);
  addPart(g, 'PS5_core', UNIT_BOX, [0.09, 0.44, 0.24], [0, 0.24, 0], pal.black);
  addPart(g, 'PS5_led_L', UNIT_BOX, [0.012, 0.41, 0.25], [-0.048, 0.25, 0], pal.neonBlue);
  addPart(g, 'PS5_led_R', UNIT_BOX, [0.012, 0.41, 0.25], [0.048, 0.25, 0], pal.neonBlue);
  addPart(g, 'PS5_plate_L', UNIT_BOX, [0.024, 0.48, 0.28], [-0.068, 0.26, 0], pal.white, [0, 0, 0.05]);
  addPart(g, 'PS5_plate_R', UNIT_BOX, [0.024, 0.48, 0.28], [0.068, 0.26, 0], pal.white, [0, 0, -0.05]);
  return g;
}

function addDualSense(parent, name, pos, rotY, pal) {
  const g = makeGroup(parent, name, pos, rotY);
  addPart(g, 'DS_pad', UNIT_BOX, [0.14, 0.045, 0.1], [0, 0.045, 0], pal.black);
  addPart(g, 'DS_shell', UNIT_BOX, [0.2, 0.04, 0.11], [0, 0.04, 0.01], pal.white);
  addPart(g, 'DS_grip_L', UNIT_CYL, [0.055, 0.12, 0.055], [-0.09, 0.032, 0.045], pal.white, [0.95, 0, -0.35]);
  addPart(g, 'DS_grip_R', UNIT_CYL, [0.055, 0.12, 0.055], [0.09, 0.032, 0.045], pal.white, [0.95, 0, 0.35]);
  addPart(g, 'DS_stick_L', UNIT_CYL, [0.025, 0.02, 0.025], [-0.045, 0.068, 0.03], pal.black);
  addPart(g, 'DS_stick_R', UNIT_CYL, [0.025, 0.02, 0.025], [0.045, 0.068, 0.03], pal.black);
  addPart(g, 'DS_led', UNIT_BOX, [0.12, 0.01, 0.012], [0, 0.064, -0.035], pal.neonBlue);
  return g;
}

function addLegoBrick(parent, name, pos, rotY, colorMat, cols = 4, rows = 2, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  const w = cols * 0.12;
  const d = rows * 0.12;
  const h = 0.14;
  addPart(g, 'Brick_body', UNIT_BOX, [w, h, d], [0, h / 2, 0], colorMat);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const sx = -w / 2 + 0.06 + c * 0.12;
      const sz = -d / 2 + 0.06 + r * 0.12;
      addPart(g, `Brick_stud_${c}_${r}`, UNIT_CYL, [0.075, 0.034, 0.075], [sx, h + 0.017, sz], colorMat);
    }
  }
  return g;
}

function addArtToyBear(parent, name, pos, rotY, colorMat, earMat, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Bear_leg_L', UNIT_CYL, [0.13, 0.24, 0.13], [-0.09, 0.12, 0], colorMat);
  addPart(g, 'Bear_leg_R', UNIT_CYL, [0.13, 0.24, 0.13], [0.09, 0.12, 0], colorMat);
  addPart(g, 'Bear_torso', UNIT_CYL, [0.28, 0.3, 0.2], [0, 0.38, 0], colorMat);
  addPart(g, 'Bear_arm_L', UNIT_CYL, [0.1, 0.24, 0.1], [-0.21, 0.4, 0], earMat, [0, 0, 0.25]);
  addPart(g, 'Bear_arm_R', UNIT_CYL, [0.1, 0.24, 0.1], [0.21, 0.4, 0], earMat, [0, 0, -0.25]);
  addPart(g, 'Bear_head', UNIT_SPHERE, [0.3, 0.25, 0.26], [0, 0.65, 0], colorMat);
  addPart(g, 'Bear_ear_L', UNIT_CYL, [0.12, 0.06, 0.12], [-0.13, 0.79, 0], earMat, [Math.PI / 2, 0, 0]);
  addPart(g, 'Bear_ear_R', UNIT_CYL, [0.12, 0.06, 0.12], [0.13, 0.79, 0], earMat, [Math.PI / 2, 0, 0]);
  return g;
}

function addGourmetBurger(parent, name, pos, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, 0, scale);
  addPart(g, 'Burger_board', UNIT_BOX, [0.46, 0.032, 0.32], [-0.04, 0.016, 0], pal.walnut);
  addPart(g, 'Burger_bun_bot', UNIT_CYL, [0.22, 0.045, 0.22], [-0.1, 0.055, 0], pal.bun);
  addPart(g, 'Burger_patty', UNIT_CYL, [0.23, 0.045, 0.23], [-0.1, 0.095, 0], pal.patty);
  addPart(g, 'Burger_cheese', UNIT_BOX, [0.21, 0.014, 0.21], [-0.1, 0.122, 0], pal.cheese, [0, 0.45, 0]);
  addPart(g, 'Burger_tomato', UNIT_CYL, [0.2, 0.022, 0.2], [-0.1, 0.138, 0], pal.tomato);
  addPart(g, 'Burger_lettuce', UNIT_CYL, [0.235, 0.018, 0.235], [-0.1, 0.155, 0], pal.lettuce);
  addPart(g, 'Burger_bun_top', UNIT_SPHERE, [0.22, 0.12, 0.22], [-0.1, 0.19, 0], pal.bun);
  addPart(g, 'Burger_skewer', UNIT_CYL, [0.012, 0.12, 0.012], [-0.1, 0.26, 0], pal.cream);
  // Side fries cup
  addPart(g, 'Fries_cup', UNIT_CYL, [0.1, 0.12, 0.09], [0.11, 0.09, -0.02], pal.crimson);
  for (let i = 0; i < 4; i++) {
    addPart(g, `Fry_${i}`, UNIT_BOX, [0.016, 0.08, 0.016], [0.08 + i * 0.02, 0.165, -0.02 + (i % 2) * 0.02], pal.yellow, [0.1, 0, (i - 1.5) * 0.12]);
  }
  return g;
}

function addSushiPlatter(parent, name, pos, rotY, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, rotY, scale);
  addPart(g, 'Sushi_geta', UNIT_BOX, [0.46, 0.04, 0.26], [0, 0.035, 0], pal.birch);
  addPart(g, 'Sushi_foot_L', UNIT_BOX, [0.05, 0.025, 0.24], [-0.16, 0.012, 0], pal.walnut);
  addPart(g, 'Sushi_foot_R', UNIT_BOX, [0.05, 0.025, 0.24], [0.16, 0.012, 0], pal.walnut);
  const netas = [pal.salmon, pal.tuna, pal.salmon, pal.cheese, pal.tuna];
  for (let i = 0; i < 5; i++) {
    const sx = -0.16 + i * 0.08;
    addPart(g, `Sushi_rice_${i}`, UNIT_BOX, [0.048, 0.028, 0.09], [sx, 0.068, 0.03], pal.rice);
    addPart(g, `Sushi_neta_${i}`, UNIT_BOX, [0.052, 0.018, 0.105], [sx, 0.088, 0.03], netas[i]);
  }
  // Rolled maki & sake bottle
  for (let m = 0; m < 3; m++) {
    const mx = -0.1 + m * 0.075;
    addPart(g, `Maki_wrap_${m}`, UNIT_CYL, [0.055, 0.038, 0.055], [mx, 0.072, -0.065], pal.black);
    addPart(g, `Maki_core_${m}`, UNIT_CYL, [0.045, 0.041, 0.045], [mx, 0.073, -0.065], pal.rice);
  }
  addPart(g, 'Sake_tokkuri', UNIT_CYL, [0.075, 0.17, 0.075], [0.29, 0.085, 0], pal.white);
  addPart(g, 'Sake_ochoko', UNIT_CYL, [0.045, 0.05, 0.045], [0.3, 0.025, 0.1], pal.emerald);
  return g;
}

function addItalianFeast(parent, name, pos, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, 0, scale);
  // Wood-fired Pizza
  addPart(g, 'Pizza_board', UNIT_CYL, [0.42, 0.022, 0.42], [-0.06, 0.011, 0.02], pal.birch);
  addPart(g, 'Pizza_crust', UNIT_CYL, [0.38, 0.024, 0.38], [-0.06, 0.032, 0.02], pal.bun);
  addPart(g, 'Pizza_sauce', UNIT_CYL, [0.32, 0.012, 0.32], [-0.06, 0.044, 0.02], pal.tomato);
  for (const [cx, cz] of [
    [-0.12, 0.08],
    [0.01, -0.04],
    [-0.04, 0.1],
    [-0.14, -0.05],
  ]) {
    addPart(g, 'Pizza_mozzarella', UNIT_CYL, [0.065, 0.014, 0.065], [cx, 0.052, cz], pal.white);
    addPart(g, 'Pizza_basil', UNIT_BOX, [0.028, 0.008, 0.042], [cx + 0.02, 0.058, cz], pal.lettuce, [0, 0.6, 0]);
  }
  // Wine bottle & glass
  addPart(g, 'Wine_bottle', UNIT_CYL, [0.085, 0.24, 0.085], [0.2, 0.12, -0.06], pal.emerald);
  addPart(g, 'Wine_neck', UNIT_CYL, [0.03, 0.09, 0.03], [0.2, 0.27, -0.06], pal.emerald);
  addPart(g, 'Wine_label', UNIT_CYL, [0.088, 0.09, 0.088], [0.2, 0.13, -0.06], pal.cream);
  addPart(g, 'Wine_glass_bowl', UNIT_CYL, [0.065, 0.08, 0.045], [0.22, 0.14, 0.09], pal.wineRed);
  addPart(g, 'Wine_glass_stem', UNIT_CYL, [0.012, 0.1, 0.012], [0.22, 0.05, 0.09], pal.clearGlass);
  return g;
}

function addMatchaSet(parent, name, pos, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, 0, scale);
  // Matcha Soft Serve Cone on stand
  addPart(g, 'Cone_stand', UNIT_CYL, [0.09, 0.04, 0.09], [-0.14, 0.02, 0.04], pal.walnut);
  addPart(g, 'Waffle_cone', UNIT_CONE, [0.1, 0.18, 0.1], [-0.14, 0.12, 0.04], pal.waffle, [Math.PI, 0, 0]);
  addPart(g, 'Soft_swirl_1', UNIT_SPHERE, [0.12, 0.08, 0.12], [-0.14, 0.23, 0.04], pal.matcha);
  addPart(g, 'Soft_swirl_2', UNIT_SPHERE, [0.09, 0.075, 0.09], [-0.14, 0.29, 0.04], pal.matcha);
  addPart(g, 'Soft_swirl_3', UNIT_CONE, [0.06, 0.07, 0.06], [-0.14, 0.34, 0.04], pal.matcha);
  // Ceremonial Chawan bowl & Bamboo whisk
  addPart(g, 'Chawan_bowl', UNIT_CYL, [0.18, 0.11, 0.15], [0.1, 0.055, -0.02], pal.matteBlack);
  addPart(g, 'Chawan_tea', UNIT_CYL, [0.155, 0.02, 0.155], [0.1, 0.105, -0.02], pal.matcha);
  addPart(g, 'Chasen_whisk', UNIT_CYL, [0.05, 0.11, 0.03], [0.24, 0.055, 0.06], pal.birch);
  return g;
}

function addPopcornCombo(parent, name, pos, pal, scale = 1) {
  const g = makeGroup(parent, name, pos, 0, scale);
  // Iconic Striped Popcorn Tub overflowing with golden kernels
  addPart(g, 'Popcorn_tub_bot', UNIT_CYL, [0.18, 0.24, 0.13], [-0.08, 0.12, 0], pal.red);
  addPart(g, 'Popcorn_stripe', UNIT_CYL, [0.165, 0.1, 0.145], [-0.08, 0.13, 0], pal.cream);
  for (const [px, py, pz] of [
    [-0.12, 0.25, 0.02],
    [-0.05, 0.26, -0.02],
    [-0.08, 0.28, 0.03],
    [-0.09, 0.25, -0.04],
  ]) {
    addPart(g, 'Popcorn_puff', UNIT_SPHERE, [0.065, 0.065, 0.065], [px, py, pz], pal.popcorn);
  }
  // Tall Cinema Fountain Drink with straw
  addPart(g, 'Soda_cup', UNIT_CYL, [0.11, 0.22, 0.08], [0.12, 0.11, 0.03], pal.crimson);
  addPart(g, 'Soda_lid', UNIT_CYL, [0.118, 0.022, 0.118], [0.12, 0.225, 0.03], pal.white);
  addPart(g, 'Soda_straw', UNIT_CYL, [0.012, 0.11, 0.012], [0.12, 0.27, 0.03], pal.yellow, [0.15, 0, 0.12]);
  return g;
}

function addCinemaClapper(parent, name, pos, rotY, pal) {
  const g = makeGroup(parent, name, pos, rotY);
  addPart(g, 'Clapper_board', UNIT_BOX, [0.34, 0.24, 0.025], [0, 0.12, 0], pal.matteBlack);
  addPart(g, 'Clapper_arm', UNIT_BOX, [0.34, 0.045, 0.028], [0.01, 0.27, 0], pal.white, [0, 0, 0.22]);
  addPart(g, 'Clapper_lines', UNIT_BOX, [0.28, 0.015, 0.03], [0, 0.14, 0], pal.white);
  // 35mm Film Reel beside clapperboard
  addPart(g, 'Reel_disc_F', UNIT_CYL, [0.26, 0.016, 0.26], [0.28, 0.15, -0.04], pal.silver, [Math.PI / 2, 0, 0]);
  addPart(g, 'Reel_film', UNIT_CYL, [0.18, 0.055, 0.18], [0.28, 0.15, -0.04], pal.black, [Math.PI / 2, 0, 0]);
  return g;
}

// ---------- Per-Brand Flagship Showcase Builder ----------

export function populateStoreInterior(shop, spec, { f, wallH, interactiveInfo, pickables }) {
  const { w = 6.6, d = 4.0, brandKo, brandEn, action = 'mallShop', accentMat, theme = 'generic' } = spec;
  const pal = getStorePalette();
  const baseInfo = { ...interactiveInfo, storeName: brandKo };

  const winX = Math.max(1.85, (2.4 + (w - 2.4) / 2) / 2);
  const winZ = d / 2 - 0.52;
  const backZ = -d / 2 + 0.34;
  const sideWingW = Math.min(2.2, (w - 2.4) / 2 - 0.22);

  // Pedestals for Left & Right Glazed Window Vitrines + Central Feature Display Island
  const leftWin = makeInteractivePod(
    shop,
    'Store_display_window_L',
    [Math.max(0.75, sideWingW * 0.56), 0.72, 0.72],
    [-winX, 0.36, winZ],
    accentMat,
    { ...baseInfo, label: `${brandKo} · 시그니처 윈도우 쇼케이스` },
    pickables
  );
  const rightWin = makeInteractivePod(
    shop,
    'Store_display_window_R',
    [Math.max(0.75, sideWingW * 0.56), 0.72, 0.72],
    [winX, 0.36, winZ],
    accentMat,
    { ...baseInfo, label: `${brandKo} · 신상품 컬렉션 쇼케이스` },
    pickables
  );
  const centerIsland = makeInteractivePod(
    shop,
    'Store_feature_display',
    [1.65, 0.86, 1.0],
    [0, 0.43, 0.18],
    accentMat,
    { ...baseInfo, label: `${brandKo} · 메인 제품 체험 테이블` },
    pickables
  );
  void leftWin;
  void rightWin;
  void centerIsland;

  // Helper for Rear Feature Wall Shelving Unit
  const buildBackShelf = (shelfWidth = Math.min(w - 1.2, 4.6), tiers = [1.25, 2.05, 2.85], frameMat = pal.darkSteel) => {
    addPart(shop, 'Store_back_fixture', UNIT_BOX, [shelfWidth, 3.3, 0.16], [0, 1.65, backZ], frameMat);
    for (const ty of tiers) {
      addPart(shop, `Store_shelf_${ty}`, UNIT_BOX, [shelfWidth - 0.2, 0.05, 0.44], [0, ty, backZ + 0.18], pal.birch);
      addPart(shop, `Store_shelf_led_${ty}`, UNIT_BOX, [shelfWidth - 0.3, 0.02, 0.04], [0, ty - 0.03, backZ + 0.34], pal.warmLed);
    }
    return shelfWidth;
  };

  if (theme === 'chanel') {
    addMannequinBust(shop, 'Store_prod_mannequin_L', [-winX, 0.72, winZ], 0.25, pal.matteBlack, pal.white, pal, 0.92);
    addPart(shop, 'Chanel_pearl_necklace', UNIT_TORUS, [0.16, 0.16, 0.12], [-winX, 1.88, winZ + 0.08], pal.cream, [1.1, 0, 0]);
    addPerfumeBottle(shop, 'Store_prod_no5_R', [winX, 0.72, winZ], pal, pal.champagneLiq, pal.gold, 2.2);
    // Center island: 3 Classic Flap Handbags under glass vitrine
    addLuxuryHandbag(shop, 'Store_prod_flap_black', [-0.45, 0.87, 0.18], 0.2, pal.black, pal.gold, 1.05);
    addLuxuryHandbag(shop, 'Store_prod_flap_cream', [0, 0.87, 0.18], 0, pal.cream, pal.gold, 1.15);
    addLuxuryHandbag(shop, 'Store_prod_flap_pink', [0.45, 0.87, 0.18], -0.2, pal.pink, pal.gold, 1.05);
    addPart(shop, 'Store_vitrine_glass', UNIT_BOX, [1.56, 0.48, 0.88], [0, 1.1, 0.18], pal.clearGlass);
    const sw = buildBackShelf(Math.min(w - 1.2, 5.0), [1.35, 2.25], pal.matteBlack);
    for (let i = -2; i <= 2; i++) {
      const bx = (i / 2.2) * (sw * 0.42);
      addLuxuryHandbag(shop, `Wall_chanel_bag_${i}`, [bx, 1.38, backZ + 0.2], 0, i % 2 ? pal.cream : pal.black, pal.gold, 0.9);
      addPerfumeBottle(shop, `Wall_chanel_perfume_${i}`, [bx, 2.28, backZ + 0.2], pal, pal.champagneLiq, pal.gold, 1.2);
    }
  } else if (theme === 'hermes') {
    addLuxuryHandbag(shop, 'Store_prod_birkin_L', [-winX, 0.72, winZ], 0.25, pal.hermesOrange, pal.gold, 1.55);
    addLuxuryHandbag(shop, 'Store_prod_kelly_R', [winX, 0.72, winZ], -0.25, pal.cream, pal.gold, 1.45);
    // Signature Orange Box Pyramid & Saddle Bag on center island
    addPart(shop, 'Hermes_box_bot', UNIT_BOX, [0.58, 0.22, 0.48], [-0.35, 0.97, 0.18], pal.hermesOrange);
    addPart(shop, 'Hermes_box_ribbon', UNIT_BOX, [0.59, 0.225, 0.05], [-0.35, 0.97, 0.18], pal.chocolate);
    addPart(shop, 'Hermes_box_top', UNIT_BOX, [0.42, 0.18, 0.36], [-0.35, 1.17, 0.18], pal.hermesOrange);
    addLuxuryHandbag(shop, 'Store_prod_hero_birkin', [0.28, 0.87, 0.18], -0.25, pal.hermesOrange, pal.gold, 1.35);
    const sw = buildBackShelf(Math.min(w - 1.4, 4.4), [1.35, 2.25], pal.walnut);
    for (let i = -1; i <= 1; i++) {
      const bx = i * (sw * 0.3);
      addLuxuryHandbag(shop, `Wall_hermes_bag_${i}`, [bx, 1.38, backZ + 0.2], 0, i === 0 ? pal.hermesOrange : pal.walnut, pal.gold, 0.95);
      addPart(shop, `Wall_hermes_box_${i}`, UNIT_BOX, [0.44, 0.24, 0.34], [bx, 2.4, backZ + 0.2], pal.hermesOrange);
    }
  } else if (theme === 'watchJewelry') {
    addLuxuryWatch(shop, 'Store_prod_rolex_L', [-winX, 0.72, winZ], 0.25, pal.gold, pal.emerald, pal, 1.9);
    addLuxuryWatch(shop, 'Store_prod_cartier_R', [winX, 0.72, winZ], -0.25, pal.silver, pal.navy, pal, 1.9);
    addRingDisplay(shop, 'Store_prod_ring_diamond', [-0.42, 0.86, 0.18], pal.diamond, pal, 1.45);
    addLuxuryWatch(shop, 'Store_prod_hero_chronograph', [0, 0.86, 0.18], 0, pal.roseGold, pal.black, pal, 1.45);
    addRingDisplay(shop, 'Store_prod_ring_ruby', [0.42, 0.86, 0.18], pal.crimson, pal, 1.45);
    addPart(shop, 'Store_vitrine_glass', UNIT_BOX, [1.56, 0.44, 0.88], [0, 1.08, 0.18], pal.clearGlass);
    const sw = buildBackShelf(Math.min(w - 1.2, 5.2), [1.35, 2.25], pal.emerald);
    for (let i = -2; i <= 2; i++) {
      const wx = (i / 2.2) * (sw * 0.42);
      addLuxuryWatch(shop, `Wall_watch_${i}`, [wx, 1.38, backZ + 0.2], 0, i % 2 ? pal.gold : pal.silver, i % 2 ? pal.emerald : pal.black, pal, 1.05);
      addRingDisplay(shop, `Wall_ring_${i}`, [wx, 2.28, backZ + 0.2], i % 2 ? pal.diamond : pal.crimson, pal, 1.1);
    }
  } else if (theme === 'eyewear') {
    addSunglasses(shop, 'Store_prod_gm_L', [-winX, 0.74, winZ], 0.25, pal.black, pal.neonBlue, pal, 2.1);
    addSunglasses(shop, 'Store_prod_gm_R', [winX, 0.74, winZ], -0.25, pal.cream, pal.amberGlass, pal, 2.1);
    // Kinetic chrome gallery sculpture + 4 sculptural glasses on center steel table
    addPart(shop, 'GM_kinetic_monolith', UNIT_CYL, [0.22, 0.72, 0.22], [0, 1.22, 0.18], pal.chrome);
    addSunglasses(shop, 'Store_prod_gm_c1', [-0.48, 0.88, 0.22], 0.3, pal.black, pal.darkLens, pal, 1.25);
    addSunglasses(shop, 'Store_prod_gm_c2', [0.48, 0.88, 0.22], -0.3, pal.red, pal.darkLens, pal, 1.25);
    const sw = buildBackShelf(Math.min(w - 1.2, 4.8), [1.3, 1.95, 2.6], pal.chrome);
    for (let i = -2; i <= 2; i++) {
      const gx = (i / 2.2) * (sw * 0.4);
      addSunglasses(shop, `Wall_eyewear_a_${i}`, [gx, 1.33, backZ + 0.2], 0, pal.black, pal.darkLens, pal, 1.15);
      addSunglasses(shop, `Wall_eyewear_b_${i}`, [gx, 1.98, backZ + 0.2], 0, pal.amberGlass, pal.neonPink, pal, 1.15);
    }
  } else if (theme === 'sneakers') {
    addSneaker(shop, 'Store_prod_jordan_L', [-winX, 0.76, winZ], 0.4, pal.red, pal.white, pal, 1.6);
    addSneaker(shop, 'Store_prod_airmax_R', [winX, 0.76, winZ], -0.4, pal.black, pal.neonBlue, pal, 1.6);
    // Hero Tiered Sneaker Plinth on center island
    addPart(shop, 'Nike_riser', UNIT_BOX, [0.64, 0.18, 0.48], [0, 0.95, 0.18], pal.neonBlue);
    addSneaker(shop, 'Store_prod_nike_hero', [0, 1.04, 0.18], 0.3, pal.white, pal.red, pal, 1.45);
    addSneaker(shop, 'Store_prod_nike_side', [-0.52, 0.86, 0.2], -0.25, pal.cobalt, pal.yellow, pal, 1.15);
    addSneaker(shop, 'Store_prod_nike_side2', [0.52, 0.86, 0.2], 0.25, pal.black, pal.white, pal, 1.15);
    const sw = buildBackShelf(Math.min(w - 1.2, 4.6), [1.2, 1.85, 2.5], pal.matteBlack);
    for (let i = -2; i <= 2; i++) {
      const sx = (i / 2.2) * (sw * 0.4);
      addSneaker(shop, `Wall_sneaker_low_${i}`, [sx, 1.23, backZ + 0.22], 0, i % 2 ? pal.red : pal.white, pal.black, pal, 0.95);
      addSneaker(shop, `Wall_sneaker_mid_${i}`, [sx, 1.88, backZ + 0.22], 0, i % 2 ? pal.cobalt : pal.yellow, pal.white, pal, 0.95);
      addSneaker(shop, `Wall_sneaker_top_${i}`, [sx, 2.53, backZ + 0.22], 0, pal.black, pal.neonBlue, pal, 0.95);
    }
  } else if (theme === 'streetwear') {
    addMannequinBust(shop, 'Store_prod_ader_L', [-winX, 0.72, winZ], 0.2, pal.cobalt, pal.cream, pal, 0.92);
    addMannequinBust(shop, 'Store_prod_ader_R', [winX, 0.72, winZ], -0.2, pal.matteBlack, pal.cobalt, pal, 0.92);
    // Folded oversized hoodie/denim stacks on stainless island
    for (let st = 0; st < 3; st++) {
      addPart(shop, `Ader_fold_L_${st}`, UNIT_BOX, [0.42, 0.085, 0.34], [-0.38, 0.9 + st * 0.088, 0.18], st === 1 ? pal.cobalt : pal.white);
      addPart(shop, `Ader_fold_R_${st}`, UNIT_BOX, [0.42, 0.085, 0.34], [0.38, 0.9 + st * 0.088, 0.18], st === 2 ? pal.cobalt : pal.navy);
    }
    addPart(shop, 'Ader_cap', UNIT_SPHERE, [0.22, 0.12, 0.24], [0, 0.92, 0.2], pal.cobalt);
    addClothingRack(shop, 'Wall_ader_rack', [0, 0, backZ + 0.35], 0, Math.min(w - 1.6, 3.8), [pal.cobalt, pal.cream, pal.black, pal.cobalt, pal.navy], pal);
  } else if (theme === 'beauty') {
    addCosmeticSet(shop, 'Store_prod_luxe_L', [-winX, 0.72, winZ], pal.emeraldGlow, pal);
    addCosmeticSet(shop, 'Store_prod_luxe_R', [winX, 0.72, winZ], pal.pink, pal);
    // Illuminated Vanity Tester Bar
    addCosmeticSet(shop, 'Store_prod_tester_C1', [-0.36, 0.86, 0.18], pal.roseGold, pal);
    addCosmeticSet(shop, 'Store_prod_tester_C2', [0.36, 0.86, 0.18], pal.pink, pal);
    addPart(shop, 'Vanity_mirror_ring', UNIT_TORUS, [0.34, 0.34, 0.08], [0, 1.15, 0.18], pal.warmLed);
    const sw = buildBackShelf(Math.min(w - 1.2, 5.2), [1.25, 1.95, 2.65], pal.cream);
    for (let i = -2; i <= 2; i++) {
      const cx = (i / 2.2) * (sw * 0.4);
      addCosmeticSet(shop, `Wall_beauty_low_${i}`, [cx, 1.28, backZ + 0.22], i % 2 ? pal.pink : pal.roseGold, pal);
      addPerfumeBottle(shop, `Wall_beauty_mid_${i}`, [cx, 1.98, backZ + 0.22], pal, pal.pink, pal.gold, 1.05);
    }
  } else if (theme === 'apple') {
    const macScreen = makeStoreScreenMat('apple_mac_scr', 256, 160, (ctx, cw, ch) => {
      fillGradient(ctx, 0, 0, cw, ch, [[0, '#0f294a'], [0.5, '#2b6cb0'], [1, '#58c7b8']], '#2b6cb0');
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MacBook Pro M4', cw / 2, ch / 2 + 8);
    });
    const iphoneScreen = makeStoreScreenMat('apple_iphone_scr', 128, 224, (ctx, cw, ch) => {
      fillGradient(ctx, 0, 0, 0, ch, [[0, '#1f2937'], [1, '#6d28d9']], '#4338ca');
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('iPhone 17', cw / 2, 118);
    });
    addLaptop(shop, 'Store_prod_macbook_L', [-winX, 0.72, winZ], 0.2, pal.silver, macScreen, pal, 1.3);
    addHeadphonesStand(shop, 'Store_prod_airpods_R', [winX, 0.72, winZ], -0.25, pal.silver, pal);
    // Birch Hero Experience Table: MacBook Pro + 2 iPhones + AirPods Max
    addLaptop(shop, 'Hero_macbook', [-0.36, 0.86, 0.18], 0, pal.chrome, macScreen, pal, 1.05);
    addSmartphone(shop, 'Hero_iphone_1', [0.22, 0.86, 0.22], 0, pal.silver, iphoneScreen, pal, false);
    addSmartphone(shop, 'Hero_iphone_2', [0.46, 0.86, 0.22], 0, pal.darkSteel, iphoneScreen, pal, false);
    addHeadphonesStand(shop, 'Hero_airpods_max', [0.64, 0.86, 0.14], -0.3, pal.neonBlue, pal);
    const keynoteMat = makeStoreScreenMat('apple_wall', 512, 256, (ctx, cw, ch) => {
      ctx.fillStyle = '#11161c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#f4f6f8';
      ctx.font = 'bold 42px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Think Different · Apple Intelligence', cw / 2, 128);
    }, 0.5);
    addPart(shop, 'Apple_wall_display', UNIT_BOX, [4.2, 1.9, 0.08], [0, 2.35, backZ + 0.08], keynoteMat);
    const sw = buildBackShelf(Math.min(w - 1.4, 4.4), [1.18], pal.birch);
    for (let i = -1; i <= 1; i++) {
      addLaptop(shop, `Wall_mac_${i}`, [i * (sw * 0.3), 1.21, backZ + 0.22], 0, pal.silver, macScreen, pal, 0.88);
    }
  } else if (theme === 'galaxy') {
    const galaxyScr = makeStoreScreenMat('galaxy_fold_scr', 160, 224, (ctx, cw, ch) => {
      fillGradient(ctx, 0, 0, cw, ch, [[0, '#07142b'], [0.5, '#1d4ed8'], [1, '#22d3ee']], '#1d4ed8');
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Galaxy AI', cw / 2, 118);
    });
    addSmartphone(shop, 'Store_prod_zfold_L', [-winX, 0.72, winZ], 0.3, pal.navy, galaxyScr, pal, true);
    addSmartphone(shop, 'Store_prod_s_ultra_R', [winX, 0.72, winZ], -0.3, pal.darkSteel, galaxyScr, pal, false);
    addSmartphone(shop, 'Hero_zfold_1', [-0.45, 0.86, 0.2], 0.15, pal.cobalt, galaxyScr, pal, true);
    addSmartphone(shop, 'Hero_zfold_2', [0, 0.86, 0.2], 0, pal.silver, galaxyScr, pal, true);
    addLaptop(shop, 'Hero_galaxy_book', [0.46, 0.86, 0.16], -0.15, pal.navy, galaxyScr, pal, 0.92);
    buildBackShelf(Math.min(w - 1.4, 4.4), [1.35, 2.25], pal.navy);
    for (let i = -1; i <= 1; i++) {
      addSmartphone(shop, `Wall_galaxy_${i}`, [i * 1.15, 1.38, backZ + 0.22], 0, pal.darkSteel, galaxyScr, pal, true);
    }
  } else if (theme === 'playstation') {
    const psScreen = makeStoreScreenMat('ps5_game_scr', 256, 160, (ctx, cw, ch) => {
      ctx.fillStyle = '#08183a';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#60a5fa';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('△  ○  ×  □', cw / 2, 72);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText('PLAYSTATION 5 PRO', cw / 2, 116);
    });
    addPS5Console(shop, 'Store_prod_ps5_L', [-winX, 0.72, winZ], 0.35, pal, 1.35);
    addDualSense(shop, 'Store_prod_dualsense_R', [winX, 0.72, winZ], -0.25, pal);
    // PlayStation Demo Station
    addPS5Console(shop, 'Hero_ps5_console', [-0.42, 0.86, 0.18], 0.2, pal, 1.15);
    addPart(shop, 'Hero_ps_tv', UNIT_BOX, [0.76, 0.44, 0.03], [0.24, 1.24, 0.05], pal.black);
    addPart(shop, 'Hero_ps_screen', UNIT_BOX, [0.72, 0.4, 0.008], [0.24, 1.24, 0.07], psScreen);
    addDualSense(shop, 'Hero_dualsense_1', [0.05, 0.86, 0.34], 0, pal);
    addDualSense(shop, 'Hero_dualsense_2', [0.42, 0.86, 0.34], 0, pal);
    const sw = buildBackShelf(Math.min(w - 1.2, 5.0), [1.3, 2.2], pal.navy);
    for (let i = -3; i <= 3; i++) {
      addPart(shop, `Wall_ps_case_${i}`, UNIT_BOX, [0.22, 0.3, 0.04], [(i / 3.2) * (sw * 0.42), 1.48, backZ + 0.22], i % 2 ? pal.cobalt : pal.neonBlue);
    }
    addPart(shop, 'Wall_ps_banner', UNIT_BOX, [3.2, 0.8, 0.05], [0, 2.65, backZ + 0.14], psScreen);
  } else if (theme === 'lego') {
    addLegoBrick(shop, 'Store_prod_brick_red_L', [-winX, 0.72, winZ], 0.35, pal.red, 4, 2, 1.45);
    addArtToyBear(shop, 'Store_prod_bearbrick_R', [winX, 0.72, winZ], -0.25, pal.yellow, pal.cobalt, 1.05);
    // Interactive Brick Build Table with Giant Castle/Bricks
    addLegoBrick(shop, 'Hero_lego_yellow', [-0.42, 0.86, 0.22], 0.2, pal.yellow, 4, 2, 1.05);
    addLegoBrick(shop, 'Hero_lego_blue', [0, 0.86, 0.18], 0, pal.cobalt, 4, 2, 1.05);
    addLegoBrick(shop, 'Hero_lego_red_top', [0, 1.01, 0.18], 0, pal.red, 2, 2, 1.05);
    addArtToyBear(shop, 'Hero_arttoy_bear', [0.45, 0.86, 0.18], -0.2, pal.crimson, pal.gold, 0.78);
    // Pick-A-Brick Wall Canisters
    const sw = buildBackShelf(Math.min(w - 1.2, 5.2), [1.25, 2.05, 2.8], pal.yellow);
    const brickColors = [pal.red, pal.yellow, pal.cobalt, pal.lettuce, pal.hermesOrange];
    for (let i = 0; i < 5; i++) {
      const lx = -sw * 0.38 + (i / 4) * (sw * 0.76);
      addLegoBrick(shop, `Wall_lego_a_${i}`, [lx, 1.28, backZ + 0.2], 0, brickColors[i], 3, 2, 0.9);
      addPart(shop, `Wall_lego_bin_${i}`, UNIT_CYL, [0.34, 0.48, 0.34], [lx, 2.32, backZ + 0.22], brickColors[(i + 2) % 5]);
    }
  } else if (theme === 'burger') {
    addGourmetBurger(shop, 'Store_prod_hell_burger_L', [-winX, 0.72, winZ], pal, 1.25);
    addGourmetBurger(shop, 'Store_prod_truffle_burger_R', [winX, 0.72, winZ], pal, 1.25);
    addGourmetBurger(shop, 'Hero_signature_burger', [-0.26, 0.86, 0.18], pal, 1.35);
    addPopcornCombo(shop, 'Hero_burger_shake', [0.34, 0.86, 0.18], pal, 0.95);
    const sw = buildBackShelf(Math.min(w - 1.2, 4.4), [1.35, 2.25], pal.darkSteel);
    for (let i = -1; i <= 1; i++) {
      addGourmetBurger(shop, `Wall_burger_${i}`, [i * (sw * 0.28), 1.38, backZ + 0.2], pal, 0.95);
    }
  } else if (theme === 'sushi') {
    addSushiPlatter(shop, 'Store_prod_omakase_L', [-winX, 0.72, winZ], 0.25, pal, 1.25);
    addSushiPlatter(shop, 'Store_prod_sashimi_R', [winX, 0.72, winZ], -0.25, pal, 1.25);
    // Cold Glass Netabako Showcase on Hinoki Hero Counter
    addSushiPlatter(shop, 'Hero_sushi_platter', [0, 0.86, 0.18], 0, pal, 1.4);
    addPart(shop, 'Sushi_glass_case', UNIT_BOX, [1.4, 0.32, 0.75], [0, 1.02, 0.18], pal.clearGlass);
    const sw = buildBackShelf(Math.min(w - 1.4, 4.2), [1.35, 2.25], pal.birch);
    for (let i = -2; i <= 2; i++) {
      addPart(shop, `Wall_sake_jar_${i}`, UNIT_CYL, [0.26, 0.34, 0.26], [(i / 2.2) * (sw * 0.4), 1.54, backZ + 0.22], i % 2 ? pal.cream : pal.emerald);
    }
  } else if (theme === 'italian') {
    addItalianFeast(shop, 'Store_prod_pizza_L', [-winX, 0.72, winZ], pal, 1.25);
    addPart(shop, 'Cheese_wheel_R', UNIT_CYL, [0.52, 0.26, 0.52], [winX, 0.85, winZ], pal.cheese);
    addPart(shop, 'Cheese_wheel_R_rind', UNIT_CYL, [0.54, 0.04, 0.54], [winX, 0.73, winZ], pal.yellow);
    addItalianFeast(shop, 'Hero_osteria_feast', [0, 0.86, 0.18], pal, 1.35);
    const sw = buildBackShelf(Math.min(w - 1.2, 5.0), [1.25, 2.0, 2.75], pal.walnut);
    for (let i = -3; i <= 3; i++) {
      const wx = (i / 3.2) * (sw * 0.42);
      addPart(shop, `Wall_wine_a_${i}`, UNIT_CYL, [0.09, 0.3, 0.09], [wx, 1.42, backZ + 0.22], pal.emerald);
      addPart(shop, `Wall_wine_b_${i}`, UNIT_CYL, [0.09, 0.3, 0.09], [wx, 2.17, backZ + 0.22], pal.wineRed);
    }
  } else if (theme === 'matcha') {
    addMatchaSet(shop, 'Store_prod_matcha_L', [-winX, 0.72, winZ], pal, 1.35);
    addPart(shop, 'Matcha_stone_mill_bot', UNIT_CYL, [0.38, 0.18, 0.38], [winX, 0.81, winZ], pal.darkSteel);
    addPart(shop, 'Matcha_stone_mill_top', UNIT_CYL, [0.34, 0.16, 0.34], [winX, 0.98, winZ], pal.darkSteel);
    addPart(shop, 'Matcha_powder_mound', UNIT_CONE, [0.22, 0.12, 0.22], [winX, 1.12, winZ], pal.matcha);
    addMatchaSet(shop, 'Hero_matcha_set', [-0.24, 0.86, 0.18], pal, 1.3);
    addMatchaSet(shop, 'Hero_matcha_chawan', [0.36, 0.86, 0.18], pal, 1.1);
    const sw = buildBackShelf(Math.min(w - 1.2, 5.0), [1.3, 2.15], pal.birch);
    for (let i = -2; i <= 2; i++) {
      const tx = (i / 2.2) * (sw * 0.4);
      addPart(shop, `Wall_matcha_tin_${i}`, UNIT_CYL, [0.18, 0.26, 0.18], [tx, 1.45, backZ + 0.22], pal.matchaDark);
      addPart(shop, `Wall_matcha_lid_${i}`, UNIT_CYL, [0.186, 0.04, 0.186], [tx, 1.59, backZ + 0.22], pal.gold);
    }
  } else if (theme === 'cinemaTickets') {
    const posterTex = makeStoreScreenMat('cinema_poster_1', 200, 300, (ctx, cw, ch) => {
      ctx.fillStyle = '#0c1830';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#f4c45c';
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPACE', cw / 2, 110);
      ctx.fillText('ODYSSEY 4DX', cw / 2, 146);
    });
    addPart(shop, 'Cinema_poster_box_L', UNIT_BOX, [0.56, 0.95, 0.08], [-winX, 1.24, winZ], posterTex);
    addCinemaClapper(shop, 'Store_prod_clapper_R', [winX - 0.14, 0.72, winZ], -0.25, pal);
    addCinemaClapper(shop, 'Hero_clapper', [-0.14, 0.86, 0.18], 0, pal);
    addPart(shop, 'Wall_showtime_board', UNIT_BOX, [3.6, 1.4, 0.08], [0, 2.2, backZ + 0.1], posterTex);
  } else if (theme === 'popcornBar') {
    addPopcornCombo(shop, 'Store_prod_popcorn_L', [-winX, 0.72, winZ], pal, 1.35);
    addPopcornCombo(shop, 'Store_prod_popcorn_R', [winX, 0.72, winZ], pal, 1.35);
    // Hero Popcorn Kettle Machine + Striped Popcorn & Soda Display
    addPart(shop, 'Pop_machine_frame', UNIT_BOX, [0.52, 0.62, 0.44], [-0.36, 1.17, 0.18], pal.clearGlass);
    addPart(shop, 'Pop_machine_roof', UNIT_BOX, [0.56, 0.12, 0.48], [-0.36, 1.52, 0.18], pal.red);
    addPart(shop, 'Pop_machine_pile', UNIT_SPHERE, [0.38, 0.24, 0.34], [-0.36, 0.98, 0.18], pal.popcorn);
    addPopcornCombo(shop, 'Hero_popcorn_combo', [0.32, 0.86, 0.2], pal, 1.25);
    const sw = buildBackShelf(Math.min(w - 1.2, 4.6), [1.3, 2.15], pal.crimson);
    for (let i = -2; i <= 2; i++) {
      addPopcornCombo(shop, `Wall_popcorn_${i}`, [(i / 2.2) * (sw * 0.4), 1.32, backZ + 0.22], pal, 0.85);
    }
  } else {
    // Generic fallback still uses refined products
    addPerfumeBottle(shop, 'Store_prod_gen_L', [-winX, 0.72, winZ], pal, pal.champagneLiq, pal.gold, 1.5);
    addLuxuryHandbag(shop, 'Store_prod_gen_R', [winX, 0.72, winZ], -0.2, pal.black, pal.gold, 1.2);
    addPerfumeBottle(shop, 'Store_hero_product', [0, 0.86, 0.18], pal, pal.emeraldGlow, pal.gold, 1.6);
  }
}
