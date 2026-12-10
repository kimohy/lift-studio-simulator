import * as THREE from 'three';

function createRobloxHeadGeometry() {
  const r = 0.132;
  const halfH = 0.125;
  const bevel = 0.036;
  const arcSteps = 5;
  const pts = [new THREE.Vector2(0, -halfH)];

  for (let i = 0; i <= arcSteps; i++) {
    const a = -Math.PI / 2 + (i / arcSteps) * (Math.PI / 2);
    pts.push(new THREE.Vector2((r - bevel) + Math.cos(a) * bevel, -(halfH - bevel) + Math.sin(a) * bevel));
  }
  for (let i = 0; i <= arcSteps; i++) {
    const a = (i / arcSteps) * (Math.PI / 2);
    pts.push(new THREE.Vector2((r - bevel) + Math.cos(a) * bevel, (halfH - bevel) + Math.sin(a) * bevel));
  }

  pts.push(new THREE.Vector2(0, halfH));
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

export const ROBLOX_HEAD_GEO = createRobloxHeadGeometry();

const SHARED_GEO = {
  head: ROBLOX_HEAD_GEO,
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
  cone: new THREE.ConeGeometry(0.03, 0.08, 6),
  torus: new THREE.TorusGeometry(0.024, 0.004, 6, 14),
};

const SHARED_MAT = {
  iris: new THREE.MeshStandardMaterial({ color: 0x17191d, roughness: 0.18, metalness: 0.04 }),
  lip: new THREE.MeshStandardMaterial({ color: 0x2b2422, roughness: 0.38 }),
  shoe: new THREE.MeshStandardMaterial({ color: 0x1e2328, roughness: 0.42, metalness: 0.05 }),
  sole: new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.55 }),
  whiteSole: new THREE.MeshStandardMaterial({ color: 0xf1f3f5, roughness: 0.48 }),
  shirt: new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.48 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xd4b26a, roughness: 0.28, metalness: 0.68 }),
  leather: new THREE.MeshStandardMaterial({ color: 0x5c3c29, roughness: 0.48 }),
  cup: new THREE.MeshStandardMaterial({ color: 0xf5f2eb, roughness: 0.42 }),
  cupLid: new THREE.MeshStandardMaterial({ color: 0x20272c, roughness: 0.35 }),
  glassFrame: new THREE.MeshStandardMaterial({ color: 0x1f252d, roughness: 0.28, metalness: 0.45 }),
  glassLens: new THREE.MeshStandardMaterial({
    color: 0xdff2ff,
    roughness: 0.12,
    metalness: 0.15,
    transparent: true,
    opacity: 0.38,
  }),
  sunglassLens: new THREE.MeshStandardMaterial({
    color: 0x121820,
    roughness: 0.12,
    metalness: 0.35,
    transparent: true,
    opacity: 0.9,
  }),
  visorLens: new THREE.MeshStandardMaterial({
    color: 0x3ec8ff,
    roughness: 0.15,
    metalness: 0.4,
    transparent: true,
    opacity: 0.82,
  }),
  blushSoft: new THREE.MeshStandardMaterial({
    color: 0xf08c8d,
    roughness: 0.65,
    transparent: true,
    opacity: 0.48,
  }),
  blushRosy: new THREE.MeshStandardMaterial({
    color: 0xe8646c,
    roughness: 0.62,
    transparent: true,
    opacity: 0.72,
  }),
  teeth: new THREE.MeshStandardMaterial({ color: 0xfafaf8, roughness: 0.25 }),
  hitProxy: new THREE.MeshBasicMaterial({ visible: false }),
};

function makeMat(params) {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.48,
    metalness: 0.03,
    ...params,
  });
  mat.userData.ownDisposable = true;
  return mat;
}

function addPart(parent, name, geo, mat, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.position.set(...pos);
  m.scale.set(...scale);
  if (rot[0] || rot[1] || rot[2]) m.rotation.set(...rot);
  parent.add(m);
  return m;
}

function buildHair(head, hairMat, hairStyle, longHair, f) {
  const style = hairStyle || (longHair ? 'long' : 'short');

  if (style === 'buzz') {
    addPart(head, 'Char_hair_crown', SHARED_GEO.box, hairMat, [0, 0.118, -f * 0.008], [0.275, 0.055, 0.275]);
    addPart(head, 'Char_hair_back', SHARED_GEO.box, hairMat, [0, 0.042, -f * 0.118], [0.268, 0.155, 0.055]);
    return;
  }

  addPart(head, 'Char_hair_crown', SHARED_GEO.box, hairMat, [0, 0.124, -f * 0.012], [0.292, 0.072, 0.292]);
  addPart(head, 'Char_hair_back', SHARED_GEO.box, hairMat, [0, 0.025, -f * 0.128], [0.286, 0.21, 0.068]);

  if (style === 'short') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_side', SHARED_GEO.box, hairMat, [side * 0.132, 0.045, -f * 0.018], [0.042, 0.14, 0.22]);
    }
    addPart(head, 'Char_hair_fringe', SHARED_GEO.box, hairMat, [0, 0.098, f * 0.112], [0.276, 0.052, 0.078]);
  } else if (style === 'parted') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_side', SHARED_GEO.box, hairMat, [side * 0.134, 0.04, -f * 0.01], [0.044, 0.155, 0.23]);
    }
    addPart(head, 'Char_hair_fringe_l', SHARED_GEO.box, hairMat, [-0.072, 0.094, f * 0.116], [0.145, 0.052, 0.072], [0, 0, 0.22]);
    addPart(head, 'Char_hair_fringe_r', SHARED_GEO.box, hairMat, [0.072, 0.102, f * 0.112], [0.138, 0.048, 0.072], [0, 0, -0.2]);
  } else if (style === 'bob') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_bob_side', SHARED_GEO.box, hairMat, [side * 0.142, -0.015, -f * 0.01], [0.052, 0.26, 0.25]);
    }
    addPart(head, 'Char_hair_fringe', SHARED_GEO.box, hairMat, [0, 0.096, f * 0.118], [0.285, 0.056, 0.076]);
    addPart(head, 'Char_hair_bob_back', SHARED_GEO.box, hairMat, [0, -0.06, -f * 0.132], [0.295, 0.14, 0.07]);
  } else if (style === 'long') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_side', SHARED_GEO.box, hairMat, [side * 0.138, -0.045, -f * 0.01], [0.048, 0.31, 0.23]);
    }
    addPart(head, 'Char_hair_fringe', SHARED_GEO.box, hairMat, [0, 0.096, f * 0.114], [0.28, 0.054, 0.076]);
    addPart(head, 'Char_hair_tail', SHARED_GEO.box, hairMat, [0, -0.145, -f * 0.135], [0.285, 0.24, 0.068]);
  } else if (style === 'ponytail') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_side', SHARED_GEO.box, hairMat, [side * 0.132, 0.045, -f * 0.016], [0.042, 0.14, 0.22]);
    }
    addPart(head, 'Char_hair_fringe', SHARED_GEO.box, hairMat, [0, 0.098, f * 0.114], [0.275, 0.052, 0.076]);
    addPart(head, 'Char_hair_ponytail_knot', SHARED_GEO.box, hairMat, [0, 0.058, -f * 0.168], [0.066, 0.066, 0.048]);
    addPart(head, 'Char_hair_ponytail', SHARED_GEO.box, hairMat, [0, -0.075, -f * 0.188], [0.092, 0.24, 0.072], [f * 0.18, 0, 0]);
  } else if (style === 'twinBuns') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_side', SHARED_GEO.box, hairMat, [side * 0.132, 0.042, -f * 0.012], [0.042, 0.145, 0.22]);
      addPart(head, 'Char_hair_twin_bun', SHARED_GEO.box, hairMat, [side * 0.145, 0.155, -f * 0.028], [0.105, 0.105, 0.105]);
    }
    addPart(head, 'Char_hair_fringe', SHARED_GEO.box, hairMat, [0, 0.098, f * 0.115], [0.28, 0.054, 0.076]);
  } else if (style === 'spiky') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_hair_side', SHARED_GEO.box, hairMat, [side * 0.132, 0.042, -f * 0.015], [0.04, 0.135, 0.21]);
      addPart(head, 'Char_hair_spike', SHARED_GEO.cone, hairMat, [side * 0.072, 0.185, f * 0.02], [1.35, 1.35, 1.35], [f * 0.22, 0, -side * 0.36]);
    }
    addPart(head, 'Char_hair_spike_c', SHARED_GEO.cone, hairMat, [0, 0.205, f * 0.032], [1.55, 1.5, 1.55], [f * 0.34, 0, 0]);
    addPart(head, 'Char_hair_spike_b', SHARED_GEO.cone, hairMat, [0, 0.182, -f * 0.055], [1.35, 1.3, 1.35], [-f * 0.32, 0, 0]);
  } else if (style === 'curly') {
    const blocks = [
      [-0.115, 0.125, f * 0.03, 0.11],
      [0.115, 0.125, f * 0.03, 0.11],
      [-0.05, 0.156, f * 0.04, 0.12],
      [0.05, 0.156, f * 0.04, 0.12],
      [0, 0.16, -f * 0.03, 0.12],
      [-0.135, 0.04, -f * 0.01, 0.095],
      [0.135, 0.04, -f * 0.01, 0.095],
      [-0.095, 0.085, -f * 0.115, 0.105],
      [0.095, 0.085, -f * 0.115, 0.105],
    ];
    for (let i = 0; i < blocks.length; i++) {
      const [bx, by, bz, bs] = blocks[i];
      addPart(head, `Char_hair_curl_${i}`, SHARED_GEO.box, hairMat, [bx, by, bz], [bs, bs, bs]);
    }
  }
}

function buildHat(head, hat, hatMat, f) {
  if (!hat || hat === 'none') return;
  if (hat === 'bellhop') {
    addPart(head, 'Bellhop_hat', SHARED_GEO.cyl, hatMat, [0, 0.165, -f * 0.004], [0.118, 0.095, 0.118]);
    addPart(head, 'Bellhop_hat_trim', SHARED_GEO.cyl, SHARED_MAT.gold, [0, 0.124, -f * 0.004], [0.122, 0.022, 0.122]);
  } else if (hat === 'cap') {
    addPart(head, 'Cap_crown', SHARED_GEO.box, hatMat, [0, 0.132, -f * 0.006], [0.295, 0.095, 0.298]);
    addPart(head, 'Cap_visor', SHARED_GEO.box, hatMat, [0, 0.095, f * 0.16], [0.27, 0.02, 0.13], [f * 0.1, 0, 0]);
  } else if (hat === 'beanie') {
    addPart(head, 'Beanie_dome', SHARED_GEO.box, hatMat, [0, 0.145, -f * 0.006], [0.294, 0.12, 0.294]);
    addPart(head, 'Beanie_cuff', SHARED_GEO.box, hatMat, [0, 0.102, -f * 0.004], [0.308, 0.052, 0.308]);
    addPart(head, 'Beanie_pom', SHARED_GEO.box, SHARED_MAT.shirt, [0, 0.222, -f * 0.012], [0.068, 0.068, 0.068]);
  } else if (hat === 'beret') {
    addPart(head, 'Beret_body', SHARED_GEO.cyl, hatMat, [0.022, 0.155, -f * 0.006], [0.165, 0.048, 0.165], [0, 0, -0.16]);
    addPart(head, 'Beret_stem', SHARED_GEO.box, hatMat, [0.026, 0.186, -f * 0.006], [0.018, 0.024, 0.018]);
  } else if (hat === 'fedora') {
    addPart(head, 'Fedora_brim', SHARED_GEO.cyl, hatMat, [0, 0.12, 0], [0.21, 0.018, 0.218]);
    addPart(head, 'Fedora_crown', SHARED_GEO.cyl, hatMat, [0, 0.168, -f * 0.004], [0.132, 0.092, 0.138]);
    addPart(head, 'Fedora_band', SHARED_GEO.cyl, SHARED_MAT.gold, [0, 0.132, -f * 0.004], [0.135, 0.022, 0.141]);
  } else if (hat === 'crown') {
    addPart(head, 'Crown_base', SHARED_GEO.cyl, SHARED_MAT.gold, [0, 0.158, 0], [0.09, 0.036, 0.09]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      addPart(head, `Crown_point_${i}`, SHARED_GEO.cone, SHARED_MAT.gold, [Math.cos(a) * 0.072, 0.194, Math.sin(a) * 0.072], [0.55, 0.62, 0.55]);
    }
  }
}

function buildFaceDetails(head, hairMat, cfg, f, faceScaleZ) {
  const eyeStyle = cfg.eyeStyle || 'classic';
  const eyeColor = cfg.eyeColor ?? 0x17191d;
  const irisMat = eyeColor === 0x17191d || eyeColor === 0x1a1c20 ? SHARED_MAT.iris : makeMat({ color: eyeColor, roughness: 0.18, metalness: 0.04 });
  const lipMat = cfg.lipColor && cfg.lipColor !== 0xb97166 ? makeMat({ color: cfg.lipColor, roughness: 0.38 }) : SHARED_MAT.lip;
  const eyebrowStyle = cfg.eyebrowStyle || 'natural';
  const mouthStyle = cfg.mouthStyle || 'neutral';
  const blush = cfg.blush || 'none';
  const glasses = cfg.glasses || 'none';
  const facialHair = cfg.facialHair || 'none';

  const zFace = f * 0.127 * faceScaleZ;

  // Classic Roblox decal-style dot eyes & flat brows
  for (const side of [-1, 1]) {
    if (eyeStyle === 'wink' && side === 1) {
      addPart(head, 'Char_eye_wink', SHARED_GEO.box, irisMat, [side * 0.044, 0.016, zFace], [0.034, 0.007, 0.012], [0, 0, -0.14]);
    } else {
      const eyeW = eyeStyle === 'round' ? 0.025 : eyeStyle === 'sharp' ? 0.028 : 0.02;
      const eyeH = eyeStyle === 'round' ? 0.034 : eyeStyle === 'gentle' ? 0.022 : eyeStyle === 'sharp' ? 0.02 : 0.032;
      const eyeRotZ = eyeStyle === 'gentle' ? side * 0.12 : eyeStyle === 'sharp' ? -side * 0.16 : 0;
      addPart(head, 'Char_eye_iris', SHARED_GEO.box, irisMat, [side * 0.044, 0.016, zFace], [eyeW, eyeH, 0.014], [0, 0, eyeRotZ]);
    }

    const browH = eyebrowStyle === 'thick' ? 0.011 : 0.006;
    const browW = eyebrowStyle === 'arched' ? 0.034 : 0.032;
    const browRot = eyebrowStyle === 'arched' ? -side * 0.18 : eyebrowStyle === 'soft' ? side * 0.05 : -side * 0.08;
    const browY = eyebrowStyle === 'arched' ? 0.048 : 0.045;
    addPart(
      head,
      'Char_brow',
      SHARED_GEO.box,
      hairMat,
      [side * 0.044, browY, zFace],
      [browW, browH, 0.012],
      [0, 0, browRot]
    );

    if (blush === 'soft' || blush === 'rosy') {
      const blushMat = blush === 'rosy' ? SHARED_MAT.blushRosy : SHARED_MAT.blushSoft;
      addPart(head, 'Char_blush', SHARED_GEO.box, blushMat, [side * 0.072, -0.02, f * 0.118 * faceScaleZ], [0.034, 0.016, 0.012]);
    }
  }

  // Classic Roblox smile / mouth
  if (mouthStyle === 'smile') {
    addPart(head, 'Char_lips', SHARED_GEO.box, lipMat, [0, -0.046, zFace], [0.044, 0.009, 0.012]);
    for (const side of [-1, 1]) {
      addPart(head, 'Char_lip_corner', SHARED_GEO.box, lipMat, [side * 0.025, -0.04, f * 0.124 * faceScaleZ], [0.014, 0.008, 0.012], [0, 0, side * 0.45]);
    }
  } else if (mouthStyle === 'grin') {
    addPart(head, 'Char_lips_grin', SHARED_GEO.box, SHARED_MAT.teeth, [0, -0.044, zFace], [0.052, 0.02, 0.012]);
    addPart(head, 'Char_lips_rim', SHARED_GEO.box, lipMat, [0, -0.056, zFace], [0.054, 0.006, 0.013]);
  } else if (mouthStyle === 'cat') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_lip_cat', SHARED_GEO.box, lipMat, [side * 0.012, -0.045, zFace], [0.024, 0.008, 0.012], [0, 0, -side * 0.35]);
    }
  } else {
    addPart(head, 'Char_lips', SHARED_GEO.box, lipMat, [0, -0.046, zFace], [0.042, 0.008, 0.012]);
  }

  if (facialHair === 'mustache') {
    for (const side of [-1, 1]) {
      addPart(head, 'Char_mustache', SHARED_GEO.box, hairMat, [side * 0.02, -0.028, f * 0.132 * faceScaleZ], [0.036, 0.012, 0.014], [0, 0, -side * 0.14]);
    }
  } else if (facialHair === 'beard') {
    addPart(head, 'Char_beard', SHARED_GEO.box, hairMat, [0, -0.088, f * 0.085 * faceScaleZ], [0.22, 0.075, 0.12]);
    addPart(head, 'Char_mustache', SHARED_GEO.box, hairMat, [0, -0.028, f * 0.132 * faceScaleZ], [0.068, 0.012, 0.014]);
  } else if (facialHair === 'stubble') {
    const stubbleMat = makeMat({ color: hairMat.color, roughness: 0.78, transparent: true, opacity: 0.42 });
    addPart(head, 'Char_stubble', SHARED_GEO.box, stubbleMat, [0, -0.082, f * 0.084 * faceScaleZ], [0.21, 0.068, 0.115]);
  }

  const zGlasses = f * 0.138 * faceScaleZ;
  if (glasses === 'round') {
    for (const side of [-1, 1]) {
      addPart(head, 'Glasses_rim', SHARED_GEO.torus, SHARED_MAT.glassFrame, [side * 0.044, 0.016, zGlasses]);
      addPart(head, 'Glasses_lens', SHARED_GEO.cyl, SHARED_MAT.glassLens, [side * 0.044, 0.016, zGlasses], [0.022, 0.004, 0.022], [Math.PI / 2, 0, 0]);
    }
    addPart(head, 'Glasses_bridge', SHARED_GEO.box, SHARED_MAT.glassFrame, [0, 0.018, zGlasses], [0.034, 0.006, 0.006]);
  } else if (glasses === 'square' || glasses === 'sunglasses') {
    const lensMat = glasses === 'sunglasses' ? SHARED_MAT.sunglassLens : SHARED_MAT.glassLens;
    for (const side of [-1, 1]) {
      addPart(head, 'Glasses_frame', SHARED_GEO.box, SHARED_MAT.glassFrame, [side * 0.046, 0.016, zGlasses], [0.056, 0.038, 0.01]);
      addPart(head, 'Glasses_lens', SHARED_GEO.box, lensMat, [side * 0.046, 0.016, zGlasses + f * 0.002], [0.046, 0.028, 0.01]);
      addPart(head, 'Glasses_arm', SHARED_GEO.box, SHARED_MAT.glassFrame, [side * 0.132, 0.018, f * 0.055], [0.008, 0.008, 0.16]);
    }
    addPart(head, 'Glasses_bridge', SHARED_GEO.box, SHARED_MAT.glassFrame, [0, 0.02, zGlasses], [0.036, 0.007, 0.008]);
  } else if (glasses === 'visor') {
    addPart(head, 'Glasses_visor', SHARED_GEO.box, SHARED_MAT.visorLens, [0, 0.018, zGlasses], [0.22, 0.044, 0.024]);
    addPart(head, 'Glasses_visor_band', SHARED_GEO.box, SHARED_MAT.glassFrame, [0, 0.038, zGlasses], [0.226, 0.009, 0.026]);
  }
}

function buildShoe(knee, shoeStyle, shoeMat, skinMat, f) {
  const style = shoeStyle || 'dress';
  if (style === 'sneakers') {
    addPart(knee, 'Char_shoe_sole', SHARED_GEO.box, SHARED_MAT.whiteSole, [0, -0.398, f * 0.01], [0.184, 0.024, 0.2]);
    addPart(knee, 'Char_shoe_upper', SHARED_GEO.box, shoeMat, [0, -0.365, f * 0.008], [0.18, 0.046, 0.188]);
    addPart(knee, 'Char_shoe_toe', SHARED_GEO.box, SHARED_MAT.whiteSole, [0, -0.372, f * 0.088], [0.176, 0.032, 0.038]);
  } else if (style === 'boots') {
    addPart(knee, 'Char_shoe_sole', SHARED_GEO.box, SHARED_MAT.sole, [0, -0.398, f * 0.01], [0.184, 0.024, 0.2]);
    addPart(knee, 'Char_shoe_upper', SHARED_GEO.box, shoeMat, [0, -0.362, f * 0.008], [0.18, 0.05, 0.188]);
    addPart(knee, 'Char_boot_shaft', SHARED_GEO.box, shoeMat, [0, -0.295, 0], [0.182, 0.11, 0.158]);
  } else if (style === 'loafers') {
    addPart(knee, 'Char_shoe_sole', SHARED_GEO.box, SHARED_MAT.sole, [0, -0.398, f * 0.01], [0.18, 0.024, 0.194]);
    addPart(knee, 'Char_shoe_upper', SHARED_GEO.box, shoeMat, [0, -0.368, f * 0.006], [0.178, 0.04, 0.184]);
    addPart(knee, 'Char_shoe_strap', SHARED_GEO.box, SHARED_MAT.gold, [0, -0.348, f * 0.035], [0.176, 0.012, 0.038]);
  } else if (style === 'sandals') {
    addPart(knee, 'Char_shoe_sole', SHARED_GEO.box, SHARED_MAT.leather, [0, -0.398, f * 0.01], [0.18, 0.024, 0.196]);
    addPart(knee, 'Char_foot_skin', SHARED_GEO.box, skinMat, [0, -0.372, f * 0.006], [0.168, 0.032, 0.172]);
    addPart(knee, 'Char_sandal_strap1', SHARED_GEO.box, shoeMat, [0, -0.354, f * 0.048], [0.178, 0.014, 0.036]);
    addPart(knee, 'Char_sandal_strap2', SHARED_GEO.box, shoeMat, [0, -0.354, -f * 0.01], [0.178, 0.014, 0.032]);
  } else {
    addPart(knee, 'Char_shoe_sole', SHARED_GEO.box, SHARED_MAT.sole, [0, -0.398, f * 0.01], [0.182, 0.024, 0.198]);
    addPart(knee, 'Char_shoe_upper', SHARED_GEO.box, shoeMat, [0, -0.364, f * 0.006], [0.178, 0.046, 0.184]);
  }
}

export function buildStylizedHuman({
  name = 'Person',
  coatColor = 0x3b4d59,
  trouserColor = 0x242c33,
  skinColor = 0xd7ac8b,
  hairColor = 0x241f1f,
  accentColor = 0xc2a36b,
  shirtColor = null,
  longHair = false,
  hat = null,
  apron = false,
  apronColor = 0x364d52,
  prop = null,
  bagColor = null,
  facingDir = -1,
  seated = false,
  pickableData = null,
  pickables = null,
  avatarConfig = null,
} = {}) {
  const cfg = avatarConfig && typeof avatarConfig === 'object' ? avatarConfig : {};
  const resolvedCoatColor = cfg.topColor ?? coatColor;
  const resolvedTrouserColor = cfg.bottomColor ?? trouserColor;
  const resolvedSkinColor = cfg.skinColor ?? skinColor;
  const resolvedHairColor = cfg.hairColor ?? hairColor;
  const resolvedAccentColor = cfg.accentColor ?? accentColor;
  const resolvedShirtColor = cfg.innerColor ?? shirtColor;
  const resolvedHat = cfg.hat !== undefined ? (cfg.hat === 'none' ? null : cfg.hat) : hat;
  const resolvedHatColor = cfg.hatColor ?? resolvedCoatColor;
  const resolvedProp = cfg.prop !== undefined ? (cfg.prop === 'none' ? null : cfg.prop) : prop;
  const resolvedBagType = cfg.bag || (bagColor ? 'tote' : 'none');
  const resolvedBagColor = resolvedBagType !== 'none' ? (cfg.bagColor ?? bagColor ?? resolvedAccentColor) : null;
  const topStyle = cfg.topStyle || 'suit';
  const bottomStyle = cfg.bottomStyle || 'trousers';
  const shoeStyle = cfg.shoeStyle || 'dress';
  const shoeColor = cfg.shoeColor ?? 0x1e2328;
  const faceShape = cfg.faceShape || 'oval';

  const f = facingDir >= 0 ? 1 : -1;
  const root = new THREE.Group();
  root.name = name;
  root.userData.dynamic = true;

  const body = new THREE.Group();
  body.name = 'Char_body';
  root.add(body);

  const coatMat = makeMat({ color: resolvedCoatColor, roughness: 0.46, metalness: 0.03 });
  const trouserMat = makeMat({ color: resolvedTrouserColor, roughness: 0.5, metalness: 0.02 });
  const skinMat = makeMat({ color: resolvedSkinColor, roughness: 0.45, metalness: 0.02 });
  const hairMat = makeMat({ color: resolvedHairColor, roughness: 0.52, metalness: 0.03 });
  const accentMat = makeMat({ color: resolvedAccentColor, roughness: 0.38, metalness: 0.25 });
  const shirtMat = resolvedShirtColor ? makeMat({ color: resolvedShirtColor, roughness: 0.46 }) : SHARED_MAT.shirt;
  const shoeMat = shoeColor === 0x1e2328 ? SHARED_MAT.shoe : makeMat({ color: shoeColor, roughness: 0.42, metalness: 0.05 });
  const hatMat = resolvedHatColor === resolvedCoatColor ? coatMat : makeMat({ color: resolvedHatColor, roughness: 0.48 });

  const isSkirtBottom = bottomStyle === 'skirt' || bottomStyle === 'pleatedSkirt' || topStyle === 'dress';
  const isShortsBottom = bottomStyle === 'shorts' && topStyle !== 'dress';
  const skirtMat = topStyle === 'dress' ? coatMat : trouserMat;

  // Blocky Roblox Pelvis + Belt / Skirt
  addPart(body, 'Char_pelvis', SHARED_GEO.box, skirtMat, [0, 0.82, 0], [0.38, 0.15, 0.21]);
  if (isSkirtBottom) {
    addPart(body, 'Char_skirt', SHARED_GEO.box, skirtMat, [0, 0.73, 0], [0.42, 0.3, 0.25]);
    if (bottomStyle === 'pleatedSkirt') {
      for (const sx of [-0.15, -0.05, 0.05, 0.15]) {
        addPart(body, 'Char_pleat', SHARED_GEO.box, accentMat, [sx, 0.73, f * 0.128], [0.022, 0.28, 0.012]);
      }
    }
  }
  addPart(body, 'Char_belt', SHARED_GEO.box, SHARED_MAT.shoe, [0, 0.895, 0], [0.39, 0.034, 0.218]);
  addPart(body, 'Char_belt_buckle', SHARED_GEO.box, SHARED_MAT.gold, [0, 0.895, f * 0.112], [0.055, 0.034, 0.014]);

  // Blocky Roblox Torso & Top Styles
  const torsoMat = topStyle === 'vest' ? shirtMat : coatMat;
  addPart(body, 'Char_torso', SHARED_GEO.box, torsoMat, [0, 1.13, 0], [0.42, 0.48, 0.22]);

  if (topStyle === 'suit' || topStyle === 'coat') {
    addPart(body, 'Char_shirt', SHARED_GEO.box, shirtMat, [0, 1.24, f * 0.106], [0.13, 0.24, 0.018]);
    for (const side of [-1, 1]) {
      addPart(
        body,
        'Char_lapel',
        SHARED_GEO.box,
        coatMat,
        [side * 0.068, 1.24, f * 0.112],
        [0.042, 0.24, 0.016],
        [0, 0, side * 0.14]
      );
    }
    if (resolvedHat === 'bellhop') {
      addPart(body, 'Bellhop_plastron', SHARED_GEO.box, SHARED_MAT.gold, [0, 1.16, f * 0.114], [0.18, 0.32, 0.016]);
    } else {
      addPart(body, 'Char_tie', SHARED_GEO.box, accentMat, [0, 1.2, f * 0.116], [0.032, 0.2, 0.014]);
    }
    if (topStyle === 'coat') {
      addPart(body, 'Char_coat_skirt', SHARED_GEO.box, coatMat, [0, 0.78, 0], [0.43, 0.26, 0.235]);
      for (const yBtn of [1.06, 0.97]) {
        addPart(body, 'Char_coat_btn', SHARED_GEO.box, SHARED_MAT.gold, [0.035, yBtn, f * 0.116], [0.022, 0.022, 0.012]);
      }
    }
  } else if (topStyle === 'hoodie') {
    addPart(body, 'Char_hood_collar', SHARED_GEO.box, coatMat, [0, 1.38, -f * 0.055], [0.24, 0.075, 0.11]);
    addPart(body, 'Char_hood_pocket', SHARED_GEO.box, coatMat, [0, 0.99, f * 0.116], [0.25, 0.13, 0.02]);
    for (const side of [-1, 1]) {
      addPart(body, 'Char_hood_string', SHARED_GEO.box, accentMat, [side * 0.036, 1.24, f * 0.116], [0.014, 0.16, 0.01]);
    }
  } else if (topStyle === 'tshirt') {
    addPart(body, 'Char_tshirt_collar', SHARED_GEO.box, accentMat, [0, 1.365, f * 0.01], [0.16, 0.024, 0.14]);
    addPart(body, 'Char_tshirt_stripe', SHARED_GEO.box, accentMat, [0, 1.18, f * 0.114], [0.424, 0.055, 0.01]);
  } else if (topStyle === 'sweater') {
    addPart(body, 'Char_turtleneck', SHARED_GEO.cyl, coatMat, [0, 1.395, 0], [0.088, 0.068, 0.088]);
    addPart(body, 'Char_sweater_hem', SHARED_GEO.box, accentMat, [0, 0.91, 0], [0.426, 0.042, 0.226]);
  } else if (topStyle === 'vest') {
    addPart(body, 'Char_vest_panel', SHARED_GEO.box, coatMat, [0, 1.12, 0], [0.426, 0.36, 0.228]);
    addPart(body, 'Char_tie', SHARED_GEO.box, accentMat, [0, 1.2, f * 0.118], [0.032, 0.2, 0.014]);
  } else if (topStyle === 'dress') {
    addPart(body, 'Char_dress_ribbon', SHARED_GEO.box, accentMat, [0, 0.91, 0], [0.428, 0.045, 0.228]);
  }

  if (apron) {
    const apronMat = makeMat({ color: apronColor, roughness: 0.5 });
    addPart(body, 'Char_apron', SHARED_GEO.box, apronMat, [0, 0.99, f * 0.118], [0.34, 0.54, 0.02]);
  }

  // Blocky Articulated Legs (Hip + Knee) + Contoured Block Shoes
  const legs = [];
  const knees = [];
  const thighMat = isSkirtBottom ? skinMat : trouserMat;
  const calfMat = isSkirtBottom || isShortsBottom ? skinMat : trouserMat;
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.098, 0.78, 0);
    body.add(hip);

    addPart(hip, 'Char_thigh', SHARED_GEO.box, thighMat, [0, -0.185, 0], [0.18, 0.37, 0.18]);

    const knee = new THREE.Group();
    knee.name = 'Char_knee_joint';
    knee.position.set(0, -0.37, 0);
    hip.add(knee);

    addPart(knee, 'Char_calf', SHARED_GEO.box, calfMat, [0, -0.185, 0], [0.176, 0.37, 0.148]);
    if (bottomStyle === 'jeans' && !isSkirtBottom) {
      addPart(knee, 'Char_jeans_cuff', SHARED_GEO.box, accentMat, [0, -0.328, 0], [0.182, 0.036, 0.156]);
    }
    buildShoe(knee, shoeStyle, shoeMat, skinMat, f);

    legs.push(hip);
    knees.push(knee);
  }

  // Peg Neck
  addPart(body, 'Char_neck', SHARED_GEO.cyl, skinMat, [0, 1.395, 0], [0.068, 0.07, 0.068]);

  // Iconic Roblox Rounded-Cylinder Head
  const head = new THREE.Group();
  head.position.set(0, 1.545, 0);
  body.add(head);

  const faceScaleX = faceShape === 'round' ? 1.04 : faceShape === 'sharp' ? 0.92 : 0.98;
  const faceScaleY = faceShape === 'round' ? 0.98 : faceShape === 'sharp' ? 1.04 : 1.0;
  const faceScaleZ = faceShape === 'round' ? 1.02 : faceShape === 'sharp' ? 0.96 : 0.98;
  addPart(head, 'Char_face', SHARED_GEO.head, skinMat, [0, 0, 0], [faceScaleX, faceScaleY, faceScaleZ]);

  buildHair(head, hairMat, cfg.hairStyle, longHair, f);
  buildHat(head, resolvedHat, hatMat, f);
  buildFaceDetails(head, hairMat, cfg, f, faceScaleZ);

  // Blocky Articulated Arms + Elbows + Block Hands
  const upperArmMat = topStyle === 'vest' ? shirtMat : coatMat;
  const forearmMat = topStyle === 'tshirt' ? skinMat : topStyle === 'vest' ? shirtMat : coatMat;
  const arms = [];
  const elbows = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.285, 1.35, 0);
    body.add(shoulder);

    addPart(shoulder, 'Char_upper_arm', SHARED_GEO.box, upperArmMat, [0, -0.115, 0], [0.138, 0.23, 0.156]);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.23, 0);
    shoulder.add(elbow);

    addPart(elbow, 'Char_forearm', SHARED_GEO.box, forearmMat, [0, -0.095, 0], [0.136, 0.19, 0.154]);
    if (topStyle !== 'tshirt') {
      addPart(elbow, 'Char_cuff', SHARED_GEO.box, shirtMat, [0, -0.185, 0], [0.14, 0.022, 0.158]);
    }
    addPart(elbow, 'Char_hand', SHARED_GEO.box, skinMat, [0, -0.22, 0], [0.134, 0.08, 0.152]);

    if (side === -1 && resolvedProp === 'briefcase') {
      addPart(elbow, 'Char_briefcase', SHARED_GEO.box, SHARED_MAT.leather, [-0.045, -0.36, 0], [0.08, 0.24, 0.34]);
      addPart(elbow, 'Char_briefcase_handle', SHARED_GEO.box, SHARED_MAT.gold, [-0.045, -0.225, 0], [0.028, 0.045, 0.1]);
    } else if (side === -1 && resolvedProp === 'suitcase') {
      addPart(elbow, 'Char_suitcase', SHARED_GEO.box, SHARED_MAT.leather, [-0.06, -0.38, 0], [0.13, 0.3, 0.25]);
    } else if (side === -1 && resolvedProp === 'cup') {
      elbow.rotation.x = f < 0 ? 0.55 : -0.55;
      addPart(elbow, 'Char_coffee_cup', SHARED_GEO.cyl, SHARED_MAT.cup, [0, -0.23, f * 0.06], [0.036, 0.088, 0.036]);
      addPart(elbow, 'Char_coffee_lid', SHARED_GEO.cyl, SHARED_MAT.cupLid, [0, -0.185, f * 0.06], [0.038, 0.012, 0.038]);
    } else if (side === -1 && resolvedProp === 'umbrella') {
      addPart(elbow, 'Char_umbrella_shaft', SHARED_GEO.cyl, SHARED_MAT.leather, [-0.025, -0.42, f * 0.055], [0.014, 0.54, 0.014], [f * 0.22, 0, 0]);
      addPart(elbow, 'Char_umbrella_canopy', SHARED_GEO.cone, accentMat, [-0.025, -0.32, f * 0.035], [1.4, 2.2, 1.4], [Math.PI + f * 0.22, 0, 0]);
    }
    if (side === 1 && resolvedBagType === 'tote' && resolvedBagColor) {
      const bagMat = makeMat({ color: resolvedBagColor, roughness: 0.42 });
      addPart(elbow, 'Char_shopping_bag', SHARED_GEO.box, bagMat, [0.05, -0.34, 0], [0.09, 0.21, 0.16]);
      addPart(elbow, 'Char_bag_handle', SHARED_GEO.box, SHARED_MAT.gold, [0.05, -0.225, 0], [0.022, 0.04, 0.08]);
    }

    shoulder.rotation.z = side * 0.03;
    arms.push(shoulder);
    elbows.push(elbow);
  }

  if (resolvedBagType === 'backpack' && resolvedBagColor) {
    const packMat = makeMat({ color: resolvedBagColor, roughness: 0.48 });
    addPart(body, 'Char_backpack', SHARED_GEO.box, packMat, [0, 1.14, -f * 0.185], [0.28, 0.34, 0.14]);
    addPart(body, 'Char_backpack_pocket', SHARED_GEO.box, accentMat, [0, 1.07, -f * 0.26], [0.21, 0.14, 0.028]);
  }

  if (seated) {
    const hipAngle = Math.PI / 2 - 0.1;
    const soleBottomY = 0.78 - 0.37 * Math.cos(hipAngle) - 0.41;
    body.position.y = -soleBottomY;
    for (let i = 0; i < legs.length; i++) {
      legs[i].rotation.x = f > 0 ? -hipAngle : hipAngle;
      knees[i].rotation.x = f > 0 ? hipAngle : -hipAngle;
    }
    for (let i = 0; i < arms.length; i++) {
      arms[i].rotation.x = f > 0 ? -0.08 : 0.08;
      elbows[i].rotation.x = f > 0 ? -1.05 : 1.05;
    }
  }

  if (pickableData) {
    const hitbox = addPart(
      root,
      'Char_hitbox',
      SHARED_GEO.box,
      SHARED_MAT.hitProxy,
      seated ? [0, 0.72, f * 0.14] : [0, 0.88, 0],
      seated ? [0.54, 1.44, 0.58] : [0.52, 1.76, 0.38]
    );
    hitbox.userData = {
      ...pickableData,
      isHitProxy: true,
      dynamic: true,
      ownerRoot: root,
    };
    if (pickables) pickables.push(hitbox);
  }

  return { root, body, head, arms, elbows, legs, knees };
}
