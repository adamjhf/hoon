import * as THREE from "./vendor/three.module.js";

const CONFIG = {
  finishDistance: 5000,
  visibleAhead: 1300,
  visibleBehind: 140,
  roadSamples: 220,
  laneWidth: 3.6,
  lanesPerDirection: 2,
  shoulder: 1.2,
  centerStripHalf: 0.4,
  player: { width: 1.9, length: 4.6, maxSpeed: 68, accel: 14, brake: 24, drag: 0.028 },
};

const HUD = {
  overlay: document.getElementById("overlay"),
  overlayKicker: document.getElementById("overlay-kicker"),
  overlayTitle: document.getElementById("overlay-title"),
  overlayCopy: document.getElementById("overlay-copy"),
  start: document.getElementById("start-button"),
  state: document.getElementById("race-state"),
  time: document.getElementById("time"),
  best: document.getElementById("best"),
  remaining: document.getElementById("remaining"),
  passes: document.getElementById("passes"),
  fps: document.getElementById("fps"),
  speed: document.getElementById("speed"),
  targetSpeed: document.getElementById("target-speed"),
  slider: document.getElementById("speed-control"),
};

class RNG {
  constructor(seed) {
    this.seed = seed >>> 0;
  }
  next() {
    this.seed = (1664525 * this.seed + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  range(min, max) {
    return min + (max - min) * this.next();
  }
  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }
}

class InputController {
  constructor(slider) {
    this.keys = new Set();
    this.slider = slider;
    this.targetKph = Number(slider.value);
    addEventListener("keydown", (event) => {
      if (event.code === "Space") event.preventDefault();
      this.keys.add(event.code);
    });
    addEventListener("keyup", (event) => this.keys.delete(event.code));
    slider.addEventListener("input", () => {
      this.targetKph = Number(slider.value);
    });
  }
  update(dt) {
    const delta = (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 60 : 0)
      - (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 60 : 0);
    if (delta) {
      this.targetKph = THREE.MathUtils.clamp(this.targetKph + delta * dt, 40, 240);
      this.slider.value = String(Math.round(this.targetKph));
    }
  }
  get steer() {
    return (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0)
      - (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0);
  }
  get braking() {
    return this.keys.has("Space");
  }
  get restart() {
    return this.keys.has("KeyR");
  }
}

function laneCenter(indexFromMedian, direction) {
  return direction * (CONFIG.centerStripHalf + CONFIG.laneWidth * (indexFromMedian + 0.5));
}

const laneSpecs = [
  { id: "same-right", direction: 1, offset: laneCenter(1, 1), desired: [15, 21], headway: [34, 62], colorBias: "neutral" },
  { id: "same-left", direction: 1, offset: laneCenter(0, 1), desired: [18, 25], headway: [72, 126], colorBias: "cool" },
  { id: "opp-inner", direction: -1, offset: laneCenter(0, -1), desired: [20, 28], headway: [72, 124], colorBias: "warm" },
  { id: "opp-outer", direction: -1, offset: laneCenter(1, -1), desired: [22, 30], headway: [96, 168], colorBias: "warm" },
];

const carPalettes = {
  neutral: [0xd8ddd7, 0x9ea7b3, 0x59616c, 0x20252b, 0xeff1f3, 0x6f767d],
  cool: [0x6da7d9, 0x335c81, 0x6bc7ff, 0x5b6ee1, 0x4f8c73, 0x88aabf],
  warm: [0xff9157, 0xd25b28, 0xb73a3a, 0xffcc66, 0x9e4f2f, 0xc76d3a],
};

function roadHalfWidth() {
  return CONFIG.centerStripHalf + CONFIG.lanesPerDirection * CONFIG.laneWidth + CONFIG.shoulder;
}

function trackX(s) {
  return Math.sin(s * 0.0023) * 14 + Math.sin(s * 0.00085 + 0.9) * 24 + Math.sin(s * 0.006) * 3;
}

function trackDX(s) {
  return Math.cos(s * 0.0023) * 14 * 0.0023 + Math.cos(s * 0.00085 + 0.9) * 24 * 0.00085 + Math.cos(s * 0.006) * 3 * 0.006;
}

function trackY(s) {
  return Math.sin(s * 0.0018 + 0.3) * 3.4 + Math.sin(s * 0.0064) * 0.8;
}

function trackDY(s) {
  return Math.cos(s * 0.0018 + 0.3) * 3.4 * 0.0018 + Math.cos(s * 0.0064) * 0.8 * 0.0064;
}

function sampleTrack(s, lateral = 0) {
  const yaw = Math.atan2(trackDX(s), 1);
  const cx = trackX(s);
  const cy = trackY(s);
  return {
    x: cx + lateral * Math.cos(yaw),
    y: cy,
    z: s - lateral * Math.sin(yaw),
    yaw,
    pitch: Math.atan2(trackDY(s), 1),
  };
}

function fmtTime(ms) {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = Math.floor(ms % 1000);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

const carProfiles = [
  {
    id: "sedan",
    lowerY: 0.58,
    lowerHeight: 0.5,
    bodyHeight: 0.48,
    bodyLength: 3.35,
    hoodLength: 1.18,
    roofHeight: 1.34,
    roofLength: 1.34,
    greenhouseHeight: 0.4,
    greenhouseLength: 1.86,
    rearDeckLength: 0.9,
    windshieldTilt: -0.75,
    rearGlassTilt: 0.72,
    wheelRadius: 0.34,
    wheelbaseFront: 1.35,
    wheelbaseRear: -1.38,
  },
  {
    id: "hatch",
    lowerY: 0.56,
    lowerHeight: 0.46,
    bodyHeight: 0.46,
    bodyLength: 3.05,
    hoodLength: 1.04,
    roofHeight: 1.28,
    roofLength: 1.52,
    greenhouseHeight: 0.46,
    greenhouseLength: 2.05,
    rearDeckLength: 0.44,
    windshieldTilt: -0.7,
    rearGlassTilt: 0.98,
    wheelRadius: 0.33,
    wheelbaseFront: 1.24,
    wheelbaseRear: -1.22,
  },
  {
    id: "suv",
    lowerY: 0.68,
    lowerHeight: 0.58,
    bodyHeight: 0.56,
    bodyLength: 3.55,
    hoodLength: 1.12,
    roofHeight: 1.48,
    roofLength: 1.52,
    greenhouseHeight: 0.5,
    greenhouseLength: 2.02,
    rearDeckLength: 0.62,
    windshieldTilt: -0.62,
    rearGlassTilt: 0.58,
    wheelRadius: 0.38,
    wheelbaseFront: 1.42,
    wheelbaseRear: -1.44,
  },
];

function makeCar(color, profile) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.42 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x161a1f, metalness: 0.12, roughness: 0.62 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x8db7d1,
    metalness: 0,
    roughness: 0.1,
    transparent: true,
    opacity: 0.72,
  });
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff2c7,
    emissive: 0xffc95e,
    emissiveIntensity: 0.45,
  });
  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff5a4f,
    emissive: 0xff3a32,
    emissiveIntensity: 0.42,
  });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.95 });

  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.86, profile.lowerHeight, 4.45), trim);
  lower.position.y = profile.lowerY;
  const main = new THREE.Mesh(new THREE.BoxGeometry(1.8, profile.bodyHeight, profile.bodyLength), paint);
  main.position.set(0, profile.lowerY + 0.3, 0.04);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.3, profile.hoodLength), paint);
  hood.position.set(0, profile.lowerY + 0.18, 1.34);
  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.28, profile.rearDeckLength), paint);
  rearDeck.position.set(0, profile.lowerY + 0.24, -1.9 + profile.rearDeckLength * 0.2);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.36, profile.roofLength), paint);
  roof.position.set(0, profile.roofHeight, -0.18);
  const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(1.38, profile.greenhouseHeight, profile.greenhouseLength), glass);
  greenhouse.position.set(0, profile.roofHeight - 0.18, -0.08);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.46, 0.12), glass);
  windshield.position.set(0, profile.roofHeight - 0.26, 0.76);
  windshield.rotation.x = profile.windshieldTilt;
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 0.12), glass);
  rearGlass.position.set(0, profile.roofHeight - 0.27, -1.02);
  rearGlass.rotation.x = profile.rearGlassTilt;
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.22, 0.18), trim);
  frontBumper.position.set(0, 0.52, 2.2);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.22, 0.18), trim);
  rearBumper.position.set(0, 0.52, -2.2);
  const headlightLeft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), headlightMaterial);
  headlightLeft.position.set(-0.56, 0.76, 2.22);
  const headlightRight = headlightLeft.clone();
  headlightRight.position.x = 0.56;
  const tailLeft = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.08), tailLightMaterial);
  tailLeft.position.set(-0.58, 0.78, -2.22);
  const tailRight = tailLeft.clone();
  tailRight.position.x = 0.58;

  const wheelGeometry = new THREE.CylinderGeometry(profile.wheelRadius, profile.wheelRadius, 0.26, 18);
  wheelGeometry.rotateZ(Math.PI / 2);
  const wheels = [
    [-0.94, profile.wheelRadius, profile.wheelbaseFront],
    [0.94, profile.wheelRadius, profile.wheelbaseFront],
    [-0.94, profile.wheelRadius, profile.wheelbaseRear],
    [0.94, profile.wheelRadius, profile.wheelbaseRear],
  ].map(([x, y, z]) => {
    const wheel = new THREE.Mesh(wheelGeometry, rubber);
    wheel.position.set(x, y, z);
    return wheel;
  });

  group.add(
    lower,
    main,
    hood,
    rearDeck,
    roof,
    greenhouse,
    windshield,
    rearGlass,
    frontBumper,
    rearBumper,
    headlightLeft,
    headlightRight,
    tailLeft,
    tailRight,
    ...wheels,
  );
  return group;
}

function carColorForLane(rng, lane) {
  const palette = carPalettes[lane.colorBias] ?? carPalettes.neutral;
  const base = new THREE.Color(palette[Math.floor(rng.next() * palette.length)]);
  const tint = rng.range(-0.08, 0.1);
  return base.offsetHSL(rng.range(-0.015, 0.015), rng.range(-0.05, 0.05), tint).getHex();
}

function carProfileForLane(rng, lane) {
  if (lane.direction === -1 && rng.next() > 0.72) return carProfiles[2];
  if (rng.next() > 0.58) return carProfiles[1];
  return carProfiles[0];
}

function randomPlayerColor() {
  const pools = [...carPalettes.neutral, ...carPalettes.cool, ...carPalettes.warm];
  return pools[Math.floor(Math.random() * pools.length)];
}

function makePlayerCockpit(color) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.38, roughness: 0.38 });
  const darkBase = new THREE.Color(color).multiplyScalar(0.72);
  const paintDark = new THREE.MeshStandardMaterial({ color: darkBase.getHex(), metalness: 0.28, roughness: 0.46 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x11161b, roughness: 0.9 });
  const satin = new THREE.MeshStandardMaterial({ color: 0x1b222a, metalness: 0.14, roughness: 0.56 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xb8d2e2,
    roughness: 0.08,
    metalness: 0,
    transparent: true,
    opacity: 0.14,
  });

  const hoodCenter = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 2.42), paint);
  hoodCenter.position.set(0, -1.01, -1.68);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.06, 0.34), paintDark);
  nose.position.set(0, -1.03, -2.58);

  const cowl = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 0.24), trim);
  cowl.position.set(0, -0.72, -0.48);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.2, 0.74), trim);
  dash.position.set(0, -0.84, -0.78);
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.18), satin);
  binnacle.position.set(0, -0.69, -0.56);
  const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.09), glass);
  cluster.position.set(0, -0.65, -0.5);
  cluster.rotation.x = -0.12;

  const windscreenBase = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 0.08), glass);
  windscreenBase.position.set(0, -0.52, -0.28);
  windscreenBase.rotation.x = -0.42;

  group.add(
    hoodCenter,
    nose,
    cowl,
    dash,
    binnacle,
    cluster,
    windscreenBase,
  );

  return group;
}

function makeCloudTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const puffs = [
    [74, 68, 34],
    [108, 52, 38],
    [142, 64, 32],
    [172, 72, 26],
    [122, 78, 34],
  ];
  for (const [x, y, r] of puffs) {
    const gradient = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
    gradient.addColorStop(0, "rgba(255,255,255,0.92)");
    gradient.addColorStop(0.6, "rgba(255,255,255,0.72)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

class CloudField {
  constructor(scene) {
    this.group = new THREE.Group();
    this.offsets = [];
    const texture = makeCloudTexture();
    const material = new THREE.SpriteMaterial({
      map: texture ?? undefined,
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    for (let i = 0; i < 18; i += 1) {
      const sprite = new THREE.Sprite(material);
      const x = (i % 6) * 70 - 170 + (i % 2) * 18;
      const y = 76 + (i % 4) * 7;
      const z = Math.floor(i / 6) * 110 - 120 + (i % 3) * 14;
      const scale = 34 + (i % 5) * 9;
      sprite.position.set(x, y, z);
      sprite.scale.set(scale * 1.8, scale, 1);
      this.offsets.push({ x, y, z });
      this.group.add(sprite);
    }

    scene.add(this.group);
  }

  update(playerS) {
    const point = sampleTrack(playerS);
    this.group.position.set(point.x, 0, point.z);
  }
}

class RoadRenderer {
  constructor(scene) {
    this.step = (CONFIG.visibleAhead + CONFIG.visibleBehind) / (CONFIG.roadSamples - 1);
    this.road = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x767d84, roughness: 0.95, metalness: 0.05 })
    );
    this.road.geometry.setIndex(this.makeIndices());
    scene.add(this.road);

    this.whiteLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xd6e2ef, transparent: true, opacity: 0.72 })
    );
    this.edgeLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfff4cf, transparent: true, opacity: 1 })
    );
    this.leftShoulder = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xd25b28, emissive: 0x4a1708, roughness: 0.76, metalness: 0.04 })
    );
    this.rightShoulder = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xd25b28, emissive: 0x4a1708, roughness: 0.76, metalness: 0.04 })
    );
    this.centerLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffd25a, transparent: true, opacity: 0.9 })
    );
    this.leftShoulder.geometry.setIndex(this.makeIndices());
    this.rightShoulder.geometry.setIndex(this.makeIndices());
    this.centerStrip = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x4f3410, roughness: 0.84, metalness: 0.04 })
    );
    this.centerStrip.geometry.setIndex(this.makeIndices());
    scene.add(this.whiteLines, this.edgeLines, this.leftShoulder, this.rightShoulder, this.centerLines, this.centerStrip);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000),
      new THREE.MeshStandardMaterial({ color: 0x223727, roughness: 1 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.8;
    scene.add(this.ground);
  }
  makeIndices() {
    const indices = [];
    for (let i = 0; i < CONFIG.roadSamples - 1; i += 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    return indices;
  }
  update(playerS) {
    const roadPos = new Float32Array(CONFIG.roadSamples * 2 * 3);
    const centerStripPos = new Float32Array(CONFIG.roadSamples * 2 * 3);
    const leftShoulderPos = new Float32Array(CONFIG.roadSamples * 2 * 3);
    const rightShoulderPos = new Float32Array(CONFIG.roadSamples * 2 * 3);
    const white = [];
    const edge = [];
    const center = [];
    for (let i = 0; i < CONFIG.roadSamples; i += 1) {
      const s = playerS - CONFIG.visibleBehind + i * this.step;
      const base = sampleTrack(s);
      const sideX = Math.cos(base.yaw);
      const sideZ = -Math.sin(base.yaw);
      const roadEdge = roadHalfWidth();
      const shoulderInner = roadEdge - CONFIG.shoulder;
      const li = i * 6;
      roadPos[li] = base.x - sideX * shoulderInner;
      roadPos[li + 1] = base.y - 0.04;
      roadPos[li + 2] = base.z + sideZ * shoulderInner;
      roadPos[li + 3] = base.x + sideX * shoulderInner;
      roadPos[li + 4] = base.y - 0.04;
      roadPos[li + 5] = base.z - sideZ * shoulderInner;

      leftShoulderPos[li] = base.x - sideX * roadEdge;
      leftShoulderPos[li + 1] = base.y - 0.02;
      leftShoulderPos[li + 2] = base.z + sideZ * roadEdge;
      leftShoulderPos[li + 3] = base.x - sideX * shoulderInner;
      leftShoulderPos[li + 4] = base.y - 0.02;
      leftShoulderPos[li + 5] = base.z + sideZ * shoulderInner;

      rightShoulderPos[li] = base.x + sideX * shoulderInner;
      rightShoulderPos[li + 1] = base.y - 0.02;
      rightShoulderPos[li + 2] = base.z - sideZ * shoulderInner;
      rightShoulderPos[li + 3] = base.x + sideX * roadEdge;
      rightShoulderPos[li + 4] = base.y - 0.02;
      rightShoulderPos[li + 5] = base.z - sideZ * roadEdge;

      centerStripPos[li] = base.x - sideX * CONFIG.centerStripHalf;
      centerStripPos[li + 1] = base.y - 0.018;
      centerStripPos[li + 2] = base.z + sideZ * CONFIG.centerStripHalf;
      centerStripPos[li + 3] = base.x + sideX * CONFIG.centerStripHalf;
      centerStripPos[li + 4] = base.y - 0.018;
      centerStripPos[li + 5] = base.z - sideZ * CONFIG.centerStripHalf;

      if (i === 0) continue;
      const prevS = s - this.step;
      const dashed = Math.floor(s / 16) % 2 === 0;
      [-(CONFIG.centerStripHalf + CONFIG.laneWidth), CONFIG.centerStripHalf + CONFIG.laneWidth].forEach((offset) => {
        if (!dashed) return;
        white.push(...this.lineSegment(prevS, s, offset));
      });
      [-shoulderInner, shoulderInner].forEach((offset) => edge.push(...this.lineSegment(prevS, s, offset)));
      [-(CONFIG.centerStripHalf * 0.58), CONFIG.centerStripHalf * 0.58].forEach((offset) =>
        center.push(...this.lineSegment(prevS, s, offset))
      );
    }
    this.road.geometry.setAttribute("position", new THREE.BufferAttribute(roadPos, 3));
    this.road.geometry.computeVertexNormals();
    this.leftShoulder.geometry.setAttribute("position", new THREE.BufferAttribute(leftShoulderPos, 3));
    this.leftShoulder.geometry.computeVertexNormals();
    this.rightShoulder.geometry.setAttribute("position", new THREE.BufferAttribute(rightShoulderPos, 3));
    this.rightShoulder.geometry.computeVertexNormals();
    this.centerStrip.geometry.setAttribute("position", new THREE.BufferAttribute(centerStripPos, 3));
    this.centerStrip.geometry.computeVertexNormals();
    this.whiteLines.geometry.setAttribute("position", new THREE.Float32BufferAttribute(white, 3));
    this.edgeLines.geometry.setAttribute("position", new THREE.Float32BufferAttribute(edge, 3));
    this.centerLines.geometry.setAttribute("position", new THREE.Float32BufferAttribute(center, 3));
    const playerPoint = sampleTrack(playerS);
    this.ground.position.set(playerPoint.x, -0.8, playerPoint.z);
  }
  lineSegment(aS, bS, offset) {
    const a = sampleTrack(aS, offset);
    const b = sampleTrack(bS, offset);
    return [a.x, a.y + 0.02, a.z, b.x, b.y + 0.02, b.z];
  }
}

class TrafficSystem {
  constructor(scene, seed) {
    this.rng = new RNG(seed);
    this.vehicles = [];
    laneSpecs.forEach((lane) => this.generateLane(scene, lane));
  }
  generateLane(scene, lane) {
    let s = this.rng.range(50, 160);
    while (s < CONFIG.finishDistance + 1400) {
      const speed = this.rng.range(lane.desired[0], lane.desired[1]);
      const profile = carProfileForLane(this.rng, lane);
      const footprint =
        profile.id === "suv"
          ? { length: [4.7, 5.3], width: [1.86, 2.02] }
          : profile.id === "hatch"
            ? { length: [3.9, 4.45], width: [1.72, 1.86] }
            : { length: [4.25, 4.95], width: [1.78, 1.92] };
      const vehicle = {
        id: `${lane.id}-${this.vehicles.length}`,
        lane,
        s,
        lateral: lane.offset + this.rng.range(-0.16, 0.16),
        speed,
        desiredSpeed: speed,
        length: this.rng.range(footprint.length[0], footprint.length[1]),
        width: this.rng.range(footprint.width[0], footprint.width[1]),
        counted: false,
        profile,
        mesh: null,
      };
      vehicle.mesh = makeCar(carColorForLane(this.rng, lane), vehicle.profile);
      vehicle.mesh.scale.z = vehicle.length / 4.4;
      vehicle.mesh.scale.x = vehicle.width / 1.9;
      scene.add(vehicle.mesh);
      this.vehicles.push(vehicle);
      s += this.rng.range(lane.headway[0], lane.headway[1]);
    }
  }
  update(dt, player) {
    for (const lane of laneSpecs) {
      const laneCars = this.vehicles
        .filter((vehicle) => vehicle.lane.id === lane.id)
        .sort((a, b) => lane.direction === 1 ? a.s - b.s : b.s - a.s);
      for (let i = 0; i < laneCars.length; i += 1) {
        const vehicle = laneCars[i];
        const lead = laneCars[i + 1];
        let accel = THREE.MathUtils.clamp(vehicle.desiredSpeed - vehicle.speed, -2.5, 1.2);
        if (lead) {
          const gap = lane.direction === 1 ? lead.s - vehicle.s : vehicle.s - lead.s;
          const safeGap = 10 + vehicle.speed * 0.85;
          if (gap < safeGap) accel = Math.min(accel, -6.2 * (1 - gap / safeGap));
        }
        vehicle.speed = THREE.MathUtils.clamp(vehicle.speed + accel * dt, 12, 40);
        vehicle.s += lane.direction * vehicle.speed * dt;
        this.placeVehicle(vehicle, player.s);
      }
    }
  }
  placeVehicle(vehicle, playerS) {
    const point = sampleTrack(vehicle.s, vehicle.lateral);
    vehicle.mesh.position.set(point.x, point.y + 0.02, point.z);
    vehicle.mesh.rotation.set(0, point.yaw + (vehicle.lane.direction === -1 ? Math.PI : 0), 0);
    vehicle.mesh.visible = vehicle.s > playerS - 220 && vehicle.s < playerS + CONFIG.visibleAhead + 120;
  }
}

class RaceSimulation {
  constructor(scene) {
    this.scene = scene;
    this.reset();
  }
  reset() {
    this.result = null;
    this.player = {
      s: 0,
      lateral: laneCenter(1, 1),
      lateralVelocity: 0,
      speed: 28,
      alive: true,
      finished: false,
      startedAt: null,
      endedAt: null,
      passes: 0,
    };
    if (this.traffic) {
      this.traffic.vehicles.forEach((vehicle) => this.scene.remove(vehicle.mesh));
    }
    this.traffic = new TrafficSystem(this.scene, Date.now() & 0xffffffff);
  }
  update(dt, input, now) {
    if (!this.player.alive || this.player.finished) return;
    if (this.player.startedAt === null) this.player.startedAt = now;
    const targetSpeed = Math.min(input.targetKph / 3.6, CONFIG.player.maxSpeed);
    const drag = this.player.speed * this.player.speed * CONFIG.player.drag * 0.01;
    if (input.braking) {
      this.player.speed = Math.max(0, this.player.speed - CONFIG.player.brake * dt);
    } else if (this.player.speed < targetSpeed) {
      this.player.speed = Math.min(targetSpeed, this.player.speed + (CONFIG.player.accel - drag) * dt);
    } else {
      this.player.speed = Math.max(targetSpeed, this.player.speed - (6 + drag) * dt);
    }

    const steerForce = input.steer * (13 + this.player.speed * 0.18);
    this.player.lateralVelocity += steerForce * dt;
    this.player.lateralVelocity *= Math.exp(-3.8 * dt);
    this.player.lateral += this.player.lateralVelocity * dt;
    this.player.s += this.player.speed * dt;

    this.traffic.update(dt, this.player);
    this.countPasses();
    this.checkBounds(now);
  }
  countPasses() {
    for (const vehicle of this.traffic.vehicles) {
      if (vehicle.lane.direction !== 1 || vehicle.counted) continue;
      if (this.player.s > vehicle.s + vehicle.length * 0.7) {
        vehicle.counted = true;
        this.player.passes += 1;
      }
    }
  }
  checkBounds(now) {
    if (Math.abs(this.player.lateral) > roadHalfWidth() - 0.6) {
      this.finish(now, false, "road edge");
      return;
    }
    for (const vehicle of this.traffic.vehicles) {
      if (Math.abs(vehicle.s - this.player.s) > (vehicle.length + CONFIG.player.length) * 0.55) continue;
      if (Math.abs(vehicle.lateral - this.player.lateral) > (vehicle.width + CONFIG.player.width) * 0.55) continue;
      this.finish(now, false, vehicle.lane.direction === -1 ? "oncoming impact" : "traffic impact");
      return;
    }
    if (this.player.s >= CONFIG.finishDistance) this.finish(now, true, "clear run");
  }
  finish(now, completed, reason) {
    this.player.alive = completed;
    this.player.finished = completed;
    this.player.endedAt = now;
    this.result = { completed, reason };
  }
  elapsed(now) {
    if (this.player.startedAt === null) return 0;
    return (this.player.endedAt ?? now) - this.player.startedAt;
  }
  snapshot() {
    return {
      player: { ...this.player },
      traffic: this.traffic.vehicles.map((vehicle) => ({
        id: vehicle.id,
        s: vehicle.s,
        lateral: vehicle.lateral,
        speed: vehicle.speed,
        lane: vehicle.lane.id,
      })),
    };
  }
}

const sceneHost = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.88;
sceneHost.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87cfff);
scene.fog = new THREE.Fog(0x9fdcff, 180, 1850);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 2500);
scene.add(camera);

const ambient = new THREE.HemisphereLight(0xeaf7ff, 0x5e7d52, 1.95);
const sun = new THREE.DirectionalLight(0xfff4d6, 1.55);
sun.position.set(140, 190, 90);
scene.add(ambient, sun);

let playerColor = randomPlayerColor();
let hood = makePlayerCockpit(playerColor);
camera.add(hood);

const road = new RoadRenderer(scene);
const clouds = new CloudField(scene);
const race = new RaceSimulation(scene);
const input = new InputController(HUD.slider);

let running = false;
let lastFrame = performance.now();
let restartHeld = false;
let fpsEstimate = 60;
const storageKey = "hoon-best";
let bestTime = Number(localStorage.getItem(storageKey) || 0);

function syncHud(now) {
  const elapsed = race.elapsed(now);
  HUD.time.textContent = fmtTime(elapsed);
  HUD.best.textContent = bestTime ? fmtTime(bestTime) : "--:--.---";
  HUD.remaining.textContent = `${Math.max(0, (CONFIG.finishDistance - race.player.s) / 1000).toFixed(1)} km`;
  HUD.passes.textContent = String(race.player.passes);
  HUD.fps.textContent = String(Math.round(fpsEstimate));
  HUD.speed.textContent = String(Math.round(race.player.speed * 3.6));
  HUD.targetSpeed.textContent = String(Math.round(input.targetKph));
  HUD.state.textContent = running ? "live run" : "single player sprint";
}

function setCamera() {
  const point = sampleTrack(race.player.s, race.player.lateral);
  const aim = sampleTrack(race.player.s + 42, race.player.lateral * 0.65);
  camera.position.set(point.x, point.y + 1.25, point.z);
  camera.rotation.set(0, 0, 0);
  camera.lookAt(aim.x, aim.y + 1.1, aim.z);
  camera.rotateZ(-race.player.lateralVelocity * 0.018);
}

function showOverlay(kicker, title, copy, button) {
  HUD.overlayKicker.textContent = kicker;
  HUD.overlayTitle.textContent = title;
  HUD.overlayCopy.textContent = copy;
  HUD.start.textContent = button;
  HUD.overlay.classList.add("active");
}

function hideOverlay() {
  HUD.overlay.classList.remove("active");
}

function restartRun() {
  race.reset();
  playerColor = randomPlayerColor();
  camera.remove(hood);
  hood = makePlayerCockpit(playerColor);
  camera.add(hood);
  running = true;
  hideOverlay();
}

HUD.start.addEventListener("click", restartRun);

function frame(now) {
  const dt = Math.min(0.032, (now - lastFrame) / 1000);
  const frameDelta = Math.max(0.001, (now - lastFrame) / 1000);
  lastFrame = now;
  fpsEstimate += ((1 / frameDelta) - fpsEstimate) * 0.08;
  input.update(dt);
  const restartEdge = input.restart && !restartHeld;
  restartHeld = input.restart;
  if (restartEdge) restartRun();
  if (running) {
    race.update(dt, input, now);
    if (race.result) {
      running = false;
      const elapsed = race.elapsed(now);
      if (race.result.completed && (!bestTime || elapsed < bestTime)) {
        bestTime = elapsed;
        localStorage.setItem(storageKey, String(bestTime));
      }
      showOverlay(
        race.result.completed ? "sector clear" : race.result.reason,
        race.result.completed ? "Run banked." : "Run over.",
        race.result.completed
          ? `5.0 km complete in ${fmtTime(elapsed)}. Snapshot-ready sim state already splits player and traffic data for later multiplayer sync.`
          : `You lost the car to ${race.result.reason}. Reset, pick a new speed program, and attack cleaner gaps.`,
        race.result.completed ? "run again" : "restart"
      );
      race.result = null;
    }
  }
  road.update(race.player.s);
  clouds.update(race.player.s);
  setCamera();
  syncHud(now);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

showOverlay(
  "single player prototype",
  "Thread the gaps.",
  "First-person traffic sprint. Use steering plus target speed control to clear slow packs without touching traffic, crossing the road edge, or gambling wrong on oncoming lanes.",
  "start run"
);

requestAnimationFrame(frame);
