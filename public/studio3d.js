import * as THREE from '/vendor/three/three.module.js';
import { OrbitControls } from '/vendor/three/OrbitControls.js';
import { OneEuroFilter, Point3DSmoother } from '/filters.js';

// Anatomical bone lengths in meters (1.72m studio mannequin)
const BONE_LEN = {
  hipsToSpine: 0.17,
  spineToChest: 0.25,
  chestToNeck: 0.16,
  neckToHead: 0.14,
  chestToShoulder: 0.19,
  upperArm: 0.29,
  lowerArm: 0.25,
  hipHalfWidth: 0.10,
  upperLeg: 0.43,
  lowerLeg: 0.41,
  foot: 0.17,
};

function makeDefaultJoints() {
  return {
    hips: { x: 0, y: 0.96, z: 0 },
    spine: { x: 0, y: 1.13, z: 0 },
    chest: { x: 0, y: 1.38, z: 0 },
    neck: { x: 0, y: 1.54, z: 0 },
    head: { x: 0, y: 1.68, z: 0 },
    headFwd: { x: 0, y: 0, z: 1 },
    lShoulder: { x: -0.19, y: 1.44, z: 0 },
    lElbow: { x: -0.34, y: 1.20, z: 0.02 },
    lWrist: { x: -0.42, y: 0.97, z: 0.05 },
    rShoulder: { x: 0.19, y: 1.44, z: 0 },
    rElbow: { x: 0.34, y: 1.20, z: 0.02 },
    rWrist: { x: 0.42, y: 0.97, z: 0.05 },
    lHip: { x: -0.10, y: 0.95, z: 0 },
    lKnee: { x: -0.10, y: 0.52, z: 0.02 },
    lAnkle: { x: -0.10, y: 0.11, z: -0.01 },
    lFoot: { x: -0.10, y: 0.04, z: 0.15 },
    rHip: { x: 0.10, y: 0.95, z: 0 },
    rKnee: { x: 0.10, y: 0.52, z: 0.02 },
    rAnkle: { x: 0.10, y: 0.11, z: -0.01 },
    rFoot: { x: 0.10, y: 0.04, z: 0.15 },
  };
}

// Sculpted mannequin segments
const SEGMENTS = [
  { key: 'clavL', a: 'chest', b: 'lShoulder', rTop: 0.044, rBot: 0.056, kind: 'armor' },
  { key: 'clavR', a: 'chest', b: 'rShoulder', rTop: 0.044, rBot: 0.056, kind: 'armor' },
  { key: 'neck', a: 'chest', b: 'neck', rTop: 0.045, rBot: 0.055, kind: 'skin' },
  { key: 'upperArmL', a: 'lShoulder', b: 'lElbow', rTop: 0.040, rBot: 0.050, kind: 'limb' },
  { key: 'lowerArmL', a: 'lElbow', b: 'lWrist', rTop: 0.030, rBot: 0.041, kind: 'limb' },
  { key: 'upperArmR', a: 'rShoulder', b: 'rElbow', rTop: 0.040, rBot: 0.050, kind: 'limb' },
  { key: 'lowerArmR', a: 'rElbow', b: 'rWrist', rTop: 0.030, rBot: 0.041, kind: 'limb' },
  { key: 'torsoLower', a: 'hips', b: 'spine', rTop: 0.1, rBot: 0.1, kind: 'boneOnly' },
  { key: 'torsoUpper', a: 'spine', b: 'chest', rTop: 0.1, rBot: 0.1, kind: 'boneOnly' },
  { key: 'hipL', a: 'hips', b: 'lHip', rTop: 0.05, rBot: 0.05, kind: 'boneOnly' },
  { key: 'hipR', a: 'hips', b: 'rHip', rTop: 0.05, rBot: 0.05, kind: 'boneOnly' },
  { key: 'thighL', a: 'lHip', b: 'lKnee', rTop: 0.054, rBot: 0.074, kind: 'limb' },
  { key: 'shinL', a: 'lKnee', b: 'lAnkle', rTop: 0.038, rBot: 0.054, kind: 'limb' },
  { key: 'thighR', a: 'rHip', b: 'rKnee', rTop: 0.054, rBot: 0.074, kind: 'limb' },
  { key: 'shinR', a: 'rKnee', b: 'rAnkle', rTop: 0.038, rBot: 0.054, kind: 'limb' },
  { key: 'footL', a: 'lAnkle', b: 'lFoot', rTop: 0.035, rBot: 0.042, kind: 'boneOnly' },
  { key: 'footR', a: 'rAnkle', b: 'rFoot', rTop: 0.035, rBot: 0.042, kind: 'boneOnly' },
];

const JOINT_SPHERES = [
  ['hips', 0.064],
  ['spine', 0.05],
  ['chest', 0.054],
  ['neck', 0.046],
  ['lShoulder', 0.056],
  ['rShoulder', 0.056],
  ['lElbow', 0.043],
  ['rElbow', 0.043],
  ['lWrist', 0.032],
  ['rWrist', 0.032],
  ['lHip', 0.066],
  ['rHip', 0.066],
  ['lKnee', 0.052],
  ['rKnee', 0.052],
  ['lAnkle', 0.039],
  ['rAnkle', 0.039],
];

const HAND_BONE_PAIRS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const UP_VEC = new THREE.Vector3(0, 1, 0);

function mid(a, b) {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
  };
}

function stepAlong(origin, target, fixedLen, fallbackDir = { x: 0, y: -1, z: 0 }) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) {
    return {
      x: origin.x + fallbackDir.x * fixedLen,
      y: origin.y + fallbackDir.y * fixedLen,
      z: origin.z + fallbackDir.z * fixedLen,
    };
  }
  const s = fixedLen / len;
  return {
    x: origin.x + dx * s,
    y: origin.y + dy * s,
    z: origin.z + dz * s,
  };
}

function normalizeVec(v, fallback = { x: 0, y: 0, z: 1 }) {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-4) return { ...fallback };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export class Studio3DViewer {
  constructor(opts = {}) {
    this.container = opts.container;
    this.onRecordTick = opts.onRecordTick || (() => {});
    this.onPlaybackTick = opts.onPlaybackTick || (() => {});

    this.displayMode = 'both'; // 'mannequin' | 'armature' | 'both'
    this.smoothing = 0.42; // 0 = snappy, 0.85 = very steady
    this.mirror3D = false;
    this.targetFps = 30;

    this.currentJoints = makeDefaultJoints();
    this.idleJoints = makeDefaultJoints();
    this.dirty = true;
    this.lastGoodRaw = {};
    this.smoothers = {};
    this.footDirectionSmoothers = {
      left: new Point3DSmoother({ minCutoff: 1.25, beta: 0.12 }),
      right: new Point3DSmoother({ minCutoff: 1.25, beta: 0.12 }),
    };
    this.lastFootDirections = {
      left: { x: 0, y: -0.35, z: 0.94 },
      right: { x: 0, y: -0.35, z: 0.94 },
    };
    this.groundOffsetSmoother = new OneEuroFilter({ minCutoff: 0.8, beta: 0.08 });
    this.handSmoothers = { left: [], right: [] };
    this.lastHands = { left: null, right: null };
    this.hasLivePose = false;

    // Recording & playback
    this.recording = false;
    this.recordFrames = [];
    this.lastRecordTs = 0;
    this.recordStartTs = 0;

    this.playing = false;
    this.playIndex = 0;
    this.lastPlayTs = 0;

    this.active = false;
    this.rafId = null;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.mannequinGroup = null;
    this.armatureGroup = null;
    this.handsGroup = null;
    this.segmentMeshes = {};
    this.boneMeshes = {};
    this.jointMeshes = {};
    this.chestMesh = null;
    this.abdomenMesh = null;
    this.pelvisMesh = null;
    this.footMeshes = {};
    this.headGroup = null;
    this.handMeshes = { left: [], right: [] };
    this.handJointMeshes = { left: [], right: [] };
    this.handPalmMeshes = { left: null, right: null };
    this.resizeObserver = null;
  }

  getSmootherParams() {
    // Map slider [0..0.85] -> One-Euro minCutoff (lower = smoother)
    const minCutoff = 3.2 - this.smoothing * 2.8; // 3.2 -> 0.82
    const beta = 0.45 - this.smoothing * 0.35;    // 0.45 -> 0.15
    return { minCutoff: Math.max(0.5, minCutoff), beta: Math.max(0.05, beta) };
  }

  init() {
    if (this.renderer || !this.container) return;

    const w = Math.max(300, this.container.clientWidth || 640);
    const h = Math.max(260, this.container.clientHeight || 440);

    // Blender dark studio viewport
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#111722');
    this.scene.fog = new THREE.Fog('#111722', 6.5, 16);

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 50);
    this.camera.position.set(1.35, 1.48, 2.85);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.92, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 10;
    this.controls.maxPolarAngle = Math.PI * 0.496;
    this.controls.update();
    this.controls.addEventListener('change', () => { this.dirty = true; });

    // 3-point studio lighting
    const hemi = new THREE.HemisphereLight('#f0e9df', '#252c38', 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff1df', 1.8);
    keyLight.position.set(3, 5, 4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 15;
    const d = 2.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#8dc9ff', 0.85);
    rimLight.position.set(-3, 3.2, -3);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight('#d3b99a', 0.35);
    fillLight.position.set(-2.5, 1.5, 2.5);
    this.scene.add(fillLight);

    // Blender grid & floor shadow catcher
    const grid = new THREE.GridHelper(10, 20, '#425064', '#252d3a');
    this.scene.add(grid);

    const floorGeo = new THREE.PlaneGeometry(14, 14);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.42 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Blender X/Y/Z axis lines
    this.scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-5, 0.002, 0), new THREE.Vector3(5, 0.002, 0)]),
        new THREE.LineBasicMaterial({ color: '#e04f5f' })
      ),
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.002, -5), new THREE.Vector3(0, 0.002, 5)]),
        new THREE.LineBasicMaterial({ color: '#58b368' })
      ),
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.7, 0)]),
        new THREE.LineBasicMaterial({ color: '#4da6ff', transparent: true, opacity: 0.55 })
      )
    );

    this.buildMannequin();
    this.applyDisplayMode();
    this.applyJointsToRig(this.currentJoints, this.lastHands);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  buildMannequin() {
    this.mannequinGroup = new THREE.Group();
    this.armatureGroup = new THREE.Group();
    this.handsGroup = new THREE.Group();

    const clayMat = new THREE.MeshStandardMaterial({
      color: '#c8bdb1',
      roughness: 0.62,
      metalness: 0.02,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: '#a99a8d',
      roughness: 0.56,
      metalness: 0.04,
    });
    const jointMat = new THREE.MeshStandardMaterial({
      color: '#b8aa9e',
      roughness: 0.58,
      metalness: 0.03,
    });
    const boneMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.28,
      metalness: 0.2,
      transparent: true,
      opacity: 0.68,
      depthTest: false,
    });
    const boneOutlineMat = new THREE.MeshBasicMaterial({
      color: '#0f172a',
      wireframe: true,
      transparent: true,
      opacity: 0.45,
      depthTest: false,
    });

    // Limb tapered cylinders & Blender octahedral bones
    for (const seg of SEGMENTS) {
      if (seg.kind !== 'boneOnly') {
        const radius = (seg.rTop + seg.rBot) * 0.5;
        const geo = seg.kind === 'limb'
          ? new THREE.CapsuleGeometry(0.5, 1, 5, 18)
          : new THREE.CylinderGeometry(seg.rTop, seg.rBot, 1, 24);
        const mat = seg.kind === 'armor' ? armorMat : clayMat;
        const mesh = new THREE.Mesh(geo, mat);
        if (seg.kind === 'limb') mesh.userData.capsuleRadius = radius;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.mannequinGroup.add(mesh);
        this.segmentMeshes[seg.key] = mesh;
      }

      const boneGeo = new THREE.OctahedronGeometry(0.052, 0);
      boneGeo.scale(0.8, 1.0, 0.8);
      const boneGroup = new THREE.Group();
      const boneSolid = new THREE.Mesh(boneGeo, boneMat);
      boneSolid.renderOrder = 20;
      const boneWire = new THREE.Mesh(boneGeo, boneOutlineMat);
      boneWire.renderOrder = 21;
      boneGroup.add(boneSolid, boneWire);
      this.armatureGroup.add(boneGroup);
      this.boneMeshes[seg.key] = boneGroup;
    }

    // Sculpted Pelvis block (flat wide anatomical hips)
    const pelvisGeo = new THREE.CylinderGeometry(0.118, 0.132, 0.15, 20);
    pelvisGeo.scale(1.12, 1.0, 0.72);
    this.pelvisMesh = new THREE.Mesh(pelvisGeo, armorMat);
    this.pelvisMesh.castShadow = true;
    this.pelvisMesh.receiveShadow = true;
    this.mannequinGroup.add(this.pelvisMesh);

    // Soft anatomical chest and abdomen volumes, instead of a hard robot block.
    const chestGeo = new THREE.SphereGeometry(1, 28, 20);
    this.chestMesh = new THREE.Mesh(chestGeo, clayMat);
    this.chestMesh.scale.set(0.18, 0.22, 0.115);
    this.chestMesh.castShadow = true;
    this.chestMesh.receiveShadow = true;
    this.mannequinGroup.add(this.chestMesh);
    const abdomenGeo = new THREE.SphereGeometry(1, 24, 18);
    this.abdomenMesh = new THREE.Mesh(abdomenGeo, armorMat);
    this.abdomenMesh.scale.set(0.125, 0.18, 0.088);
    this.abdomenMesh.castShadow = true;
    this.abdomenMesh.receiveShadow = true;
    this.mannequinGroup.add(this.abdomenMesh);

    // Rounded studio feet with a soft toe and heel, avoiding the blocky robot look.
    for (const side of ['left', 'right']) {
      const fGroup = new THREE.Group();
      const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.12, 5, 16), clayMat);
      sole.rotation.x = Math.PI / 2;
      sole.position.set(0, 0, 0.055);
      sole.castShadow = true;
      sole.receiveShadow = true;
      fGroup.add(sole);
      this.mannequinGroup.add(fGroup);
      this.footMeshes[side] = fGroup;
    }

    // Joint spheres
    for (const [key, r] of JOINT_SPHERES) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), jointMat);
      mesh.castShadow = true;
      this.mannequinGroup.add(mesh);
      this.jointMeshes[key] = mesh;
    }

    // Human-readable mannequin face: soft features instead of a robotic visor.
    this.headGroup = new THREE.Group();
    const skullGeo = new THREE.SphereGeometry(0.108, 24, 18);
    skullGeo.scale(0.84, 1.07, 0.96);
    const skull = new THREE.Mesh(skullGeo, clayMat);
    skull.castShadow = true;
    skull.position.y = 0.042;

    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: '#e6e1dc', roughness: 0.42 });
    const irisMat = new THREE.MeshStandardMaterial({ color: '#435d70', roughness: 0.3, metalness: 0.05 });
    const mouthMat = new THREE.MeshStandardMaterial({ color: '#755c56', roughness: 0.8 });
    const eyes = [];
    for (const x of [-0.038, 0.038]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), eyeWhiteMat);
      eye.scale.set(1.15, 0.72, 0.55);
      eye.position.set(x, 0.055, 0.086);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.007, 12, 10), irisMat);
      iris.position.set(x, 0.055, 0.095);
      eyes.push(eye, iris);
    }
    const noseBridge = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 10), armorMat);
    noseBridge.scale.set(0.62, 1.25, 0.75);
    noseBridge.position.set(0, 0.027, 0.089);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.004, 0.004), mouthMat);
    mouth.position.set(0, -0.012, 0.093);

    const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.068, 0.065, 14), armorMat);
    jaw.position.set(0, -0.036, 0.024);

    const earGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.018, 12);
    earGeo.rotateZ(Math.PI / 2);
    const earL = new THREE.Mesh(earGeo, jointMat);
    earL.position.set(-0.088, 0.042, 0);
    const earR = new THREE.Mesh(earGeo, jointMat);
    earR.position.set(0.088, 0.042, 0);

    this.headGroup.add(skull, noseBridge, mouth, jaw, earL, earR, ...eyes);
    this.mannequinGroup.add(this.headGroup);

    // Articulated hands with a soft palm volume, plus the 21 tracked joints.
    for (const side of ['left', 'right']) {
      const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), clayMat);
      palm.scale.set(0.035, 0.045, 0.012);
      palm.castShadow = true;
      palm.receiveShadow = true;
      this.handsGroup.add(palm);
      this.handPalmMeshes[side] = palm;
      for (let i = 0; i < HAND_BONE_PAIRS.length; i++) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0082, 0.0102, 1, 8), clayMat);
        m.visible = false;
        m.castShadow = true;
        this.handsGroup.add(m);
        this.handMeshes[side].push(m);
      }
      for (let i = 0; i < 21; i++) {
        const j = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 10, 8), clayMat);
        j.visible = false;
        this.handsGroup.add(j);
        this.handJointMeshes[side].push(j);
      }
    }

    this.scene.add(this.mannequinGroup, this.armatureGroup, this.handsGroup);
  }

  applyDisplayMode() {
    if (!this.mannequinGroup || !this.armatureGroup) return;
    this.mannequinGroup.visible = this.displayMode === 'mannequin' || this.displayMode === 'both';
    this.armatureGroup.visible = this.displayMode === 'armature' || this.displayMode === 'both';
    this.handsGroup.visible = true;
  }

  setDisplayMode(mode) {
    this.displayMode = mode;
    this.applyDisplayMode();
  }

  setSmoothing(val) {
    this.smoothing = THREE.MathUtils.clamp(Number(val) || 0, 0, 0.85);
    const params = this.getSmootherParams();
    for (const k of Object.keys(this.smoothers)) {
      this.smoothers[k].setParams(params);
    }
  }

  setMirror3D(flag) {
    this.mirror3D = Boolean(flag);
  }

  setCameraPreset(preset) {
    if (!this.camera || !this.controls) return;
    this.controls.target.set(0, 0.92, 0);
    if (preset === 'front') this.camera.position.set(0, 1.12, 3.05);
    else if (preset === 'side') this.camera.position.set(3.05, 1.12, 0);
    else if (preset === 'top') this.camera.position.set(0, 4.3, 0.35);
    else if (preset === 'back') this.camera.position.set(0, 1.12, -3.05);
    else this.camera.position.set(1.35, 1.48, 2.85);
    this.controls.update();
  }

  handleResize() {
    if (!this.renderer || !this.camera || !this.container) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  start() {
    this.init();
    this.active = true;
    this.handleResize();
    if (this.rafId) return;
    const loop = (now) => {
      if (!this.active) {
        this.rafId = null;
        return;
      }
      this.tick(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  tick(now) {
    if (this.playing && this.recordFrames.length > 0) {
      if (now - this.lastPlayTs >= 1000 / this.targetFps) {
        this.lastPlayTs = now;
        this.playIndex = (this.playIndex + 1) % this.recordFrames.length;
        const fr = this.recordFrames[this.playIndex];
        this.applyJointsToRig(fr.joints, fr.hands || { left: null, right: null });
        this.dirty = true;
        this.onPlaybackTick(this.playIndex, this.recordFrames.length);
      }
    } else if (!this.hasLivePose && this.recordFrames.length === 0) {
      const t = now * 0.0018;
      const idle = this.idleJoints;
      idle.chest.y = 1.38 + Math.sin(t) * 0.009;
      idle.head.y = 1.68 + Math.sin(t) * 0.011;
      idle.lShoulder.y = 1.44 + Math.sin(t) * 0.007;
      idle.rShoulder.y = 1.44 + Math.sin(t) * 0.007;
      this.applyJointsToRig(idle, { left: null, right: null });
      this.dirty = true;
    }

    if (this.controls) this.controls.update();
    if (this.dirty && this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
  }

  updateFromPoseData(data) {
    if (!data) return;
    this.dirty = true;

    const effectiveMirror = Boolean(data.mirrored) !== Boolean(this.mirror3D);
    const signX = effectiveMirror ? -1 : 1;

    // 3D hands
    const nextHands = { left: null, right: null };
    if (Array.isArray(data.handsWorld) && data.handsWorld.length > 0) {
      for (let i = 0; i < data.handsWorld.length; i++) {
        let handed = data.handsHandedness?.[i] === 'Left' ? 'left' : 'right';
        if (effectiveMirror) handed = handed === 'left' ? 'right' : 'left';
        const pts = data.handsWorld[i];
        if (!pts || pts.length < 21) continue;
        const tSecHands = performance.now() / 1000;
        const hp = this.getSmootherParams();
        nextHands[handed] = pts.map((p, pi) => {
          if (!this.handSmoothers[handed][pi]) {
            this.handSmoothers[handed][pi] = new Point3DSmoother(hp);
          }
          return this.handSmoothers[handed][pi].filter(
            { x: p.x * signX * 1.12, y: -p.y * 1.12, z: -p.z * 1.12 },
            tSecHands
          );
        });
      }
    }

    if (!data.poseWorld || data.poseWorld.length < 29) {
      this.lastHands = nextHands;
      return;
    }

    this.hasLivePose = true;
    const wl = data.poseWorld;
    const mp = (idx) => {
      const p = wl[idx];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        return this.lastGoodRaw[idx] ? { ...this.lastGoodRaw[idx] } : { x: 0, y: 0, z: 0, visibility: 0 };
      }
      const vis = p?.visibility ?? 1;
      if (vis < 0.35 && this.lastGoodRaw[idx]) {
        return { ...this.lastGoodRaw[idx] };
      }
      const mapped = { x: p.x * signX, y: -p.y, z: -p.z, visibility: vis };
      this.lastGoodRaw[idx] = mapped;
      return mapped;
    };

    // Raw directions in Y-up meters
    let lHipR = mp(23), rHipR = mp(24);
    let lShR = mp(11), rShR = mp(12);
    let lElR = mp(13), rElR = mp(14);
    let lWrR = mp(15), rWrR = mp(16);
    let lKneeR = mp(25), rKneeR = mp(26);
    let lAnkR = mp(27), rAnkR = mp(28);
    let lHeelR = mp(29), rHeelR = mp(30);
    let lFootR = mp(31), rFootR = mp(32);
    const lEar = mp(7), rEar = mp(8), nose = mp(0);

    if (effectiveMirror) {
      [lHipR, rHipR] = [rHipR, lHipR];
      [lShR, rShR] = [rShR, lShR];
      [lElR, rElR] = [rElR, lElR];
      [lWrR, rWrR] = [rWrR, lWrR];
      [lKneeR, rKneeR] = [rKneeR, lKneeR];
      [lAnkR, rAnkR] = [rAnkR, lAnkR];
      [lHeelR, rHeelR] = [rHeelR, lHeelR];
      [lFootR, rFootR] = [rFootR, lFootR];
    }

    const rawHips = mid(lHipR, rHipR);
    const rawChest = mid(lShR, rShR);
    const rawHead = mid(lEar, rEar);

    // Build anatomically locked skeleton (never stretches/squashes!)
    const hips = { x: rawHips.x, y: rawHips.y, z: rawHips.z };
    const spine = stepAlong(hips, mid(rawHips, rawChest), BONE_LEN.hipsToSpine, { x: 0, y: 1, z: 0 });
    const chest = stepAlong(spine, rawChest, BONE_LEN.spineToChest, { x: 0, y: 1, z: 0 });
    const neck = stepAlong(chest, mid(rawChest, rawHead), BONE_LEN.chestToNeck, { x: 0, y: 1, z: 0 });
    const head = stepAlong(neck, rawHead, BONE_LEN.neckToHead, { x: 0, y: 1, z: 0 });

    const lShoulder = stepAlong(chest, lShR, BONE_LEN.chestToShoulder, { x: -1, y: 0, z: 0 });
    const rShoulder = stepAlong(chest, rShR, BONE_LEN.chestToShoulder, { x: 1, y: 0, z: 0 });
    const lElbow = stepAlong(lShoulder, lElR, BONE_LEN.upperArm, { x: -0.4, y: -0.9, z: 0 });
    const rElbow = stepAlong(rShoulder, rElR, BONE_LEN.upperArm, { x: 0.4, y: -0.9, z: 0 });
    const lWrist = stepAlong(lElbow, lWrR, BONE_LEN.lowerArm, { x: -0.2, y: -1, z: 0 });
    const rWrist = stepAlong(rElbow, rWrR, BONE_LEN.lowerArm, { x: 0.2, y: -1, z: 0 });

    const lHip = stepAlong(hips, lHipR, BONE_LEN.hipHalfWidth, { x: -1, y: 0, z: 0 });
    const rHip = stepAlong(hips, rHipR, BONE_LEN.hipHalfWidth, { x: 1, y: 0, z: 0 });
    const lKnee = stepAlong(lHip, lKneeR, BONE_LEN.upperLeg, { x: 0, y: -1, z: 0 });
    const rKnee = stepAlong(rHip, rKneeR, BONE_LEN.upperLeg, { x: 0, y: -1, z: 0 });
    const lAnkle = stepAlong(lKnee, lAnkR, BONE_LEN.lowerLeg, { x: 0, y: -1, z: 0 });
    const rAnkle = stepAlong(rKnee, rAnkR, BONE_LEN.lowerLeg, { x: 0, y: -1, z: 0 });
    const tSec = performance.now() / 1000;
    const footFallback = { x: 0, y: -0.35, z: 0.94 };
    const footDirection = (side, heel, toe) => {
      const confidence = Math.min(heel.visibility ?? 1, toe.visibility ?? 1);
      if (confidence < 0.35) return this.lastFootDirections[side];
      const raw = normalizeVec({
        x: toe.x - heel.x,
        y: toe.y - heel.y,
        z: toe.z - heel.z,
      }, footFallback);
      const stable = this.footDirectionSmoothers[side].filter(raw, tSec);
      this.lastFootDirections[side] = normalizeVec(stable, footFallback);
      return this.lastFootDirections[side];
    };
    const placeFoot = (ankle, dir) => ({
      x: ankle.x + dir.x * BONE_LEN.foot,
      y: ankle.y + dir.y * BONE_LEN.foot,
      z: ankle.z + dir.z * BONE_LEN.foot,
    });
    const lFoot = placeFoot(lAnkle, footDirection('left', lHeelR, lFootR));
    const rFoot = placeFoot(rAnkle, footDirection('right', rHeelR, rFootR));

    // Prefer high-accuracy FaceLandmarker head forward vector when available
    let headFwd = normalizeVec({
      x: nose.x - rawHead.x,
      y: nose.y - rawHead.y,
      z: nose.z - rawHead.z,
    });
    if (data.faceHeadFwd) {
      headFwd = normalizeVec({
        x: data.faceHeadFwd.x * (this.mirror3D ? -1 : 1),
        y: data.faceHeadFwd.y,
        z: data.faceHeadFwd.z,
      }, headFwd);
    }

    const locked = {
      hips, spine, chest, neck, head, headFwd,
      lShoulder, rShoulder, lElbow, rElbow, lWrist, rWrist,
      lHip, rHip, lKnee, rKnee, lAnkle, rAnkle, lFoot, rFoot,
    };

    // Ground lowest foot/ankle firmly at floor level y = 0.03
    const lowestY = Math.min(lAnkle.y, rAnkle.y, lFoot.y, rFoot.y);
    const offsetY = this.groundOffsetSmoother.filter(-lowestY + 0.04, tSec);
    for (const k of Object.keys(locked)) {
      if (k !== 'headFwd') locked[k].y += offsetY;
    }

    // Apply One-Euro smoothing per joint (rock steady when still, snappy when moving!)
    const params = this.getSmootherParams();
    const smoothed = {};
    for (const k of Object.keys(locked)) {
      if (!this.smoothers[k]) {
        this.smoothers[k] = new Point3DSmoother(params);
      }
      smoothed[k] = this.smoothers[k].filter(locked[k], tSec);
    }
    // Keep each foot rigid after filtering its ankle and toe independently.
    for (const [ankleKey, footKey] of [['lAnkle', 'lFoot'], ['rAnkle', 'rFoot']]) {
      const dir = normalizeVec({
        x: smoothed[footKey].x - smoothed[ankleKey].x,
        y: smoothed[footKey].y - smoothed[ankleKey].y,
        z: smoothed[footKey].z - smoothed[ankleKey].z,
      }, footFallback);
      smoothed[footKey] = {
        x: smoothed[ankleKey].x + dir.x * BONE_LEN.foot,
        y: smoothed[ankleKey].y + dir.y * BONE_LEN.foot,
        z: smoothed[ankleKey].z + dir.z * BONE_LEN.foot,
      };
    }

    this.currentJoints = smoothed;
    this.lastHands = nextHands;

    if (!this.playing) {
      this.applyJointsToRig(this.currentJoints, this.lastHands);
    }

    if (this.recording) {
      const now = performance.now();
      if (now - this.lastRecordTs >= 1000 / this.targetFps) {
        this.lastRecordTs = now;
        const jClone = {};
        for (const k of Object.keys(this.currentJoints)) {
          jClone[k] = { ...this.currentJoints[k] };
        }
        const hClone = {
          left: this.lastHands.left ? this.lastHands.left.map((p) => ({ x: p.x, y: p.y, z: p.z })) : null,
          right: this.lastHands.right ? this.lastHands.right.map((p) => ({ x: p.x, y: p.y, z: p.z })) : null,
        };
        this.recordFrames.push({
          t: (now - this.recordStartTs) / 1000,
          joints: jClone,
          hands: hClone,
        });
        this.onRecordTick(this.recordFrames.length, (now - this.recordStartTs) / 1000);
      }
    }
  }

  alignCylinder(obj, pA, pB, isOcta = false) {
    const a = new THREE.Vector3(pA.x, pA.y, pA.z);
    const b = new THREE.Vector3(pB.x, pB.y, pB.z);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) { obj.visible = false; return; }
    obj.visible = true;
    obj.position.copy(a).add(b).multiplyScalar(0.5);
    obj.quaternion.setFromUnitVectors(UP_VEC, dir.normalize());
    if (isOcta) {
      const wScale = Math.max(0.5, Math.min(1.3, len * 2.1));
      obj.scale.set(wScale, len * 9.5, wScale);
    } else if (obj.userData.capsuleRadius) {
      const diameter = obj.userData.capsuleRadius * 2;
      obj.scale.set(diameter, len * 0.5, diameter);
    } else {
      obj.scale.set(1, len, 1);
    }
  }

  orientTorsoBlock(mesh, pBot, pTop, pLeft, pRight) {
    if (!mesh) return;
    const bot = new THREE.Vector3(pBot.x, pBot.y, pBot.z);
    const top = new THREE.Vector3(pTop.x, pTop.y, pTop.z);
    const up = new THREE.Vector3().subVectors(top, bot).normalize();
    const right = new THREE.Vector3(pRight.x - pLeft.x, pRight.y - pLeft.y, pRight.z - pLeft.z).normalize();
    const fwd = new THREE.Vector3().crossVectors(right, up).normalize();
    if (fwd.lengthSq() < 0.01) return;
    const orthoRight = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const mat = new THREE.Matrix4().makeBasis(orthoRight, up, fwd);
    mesh.position.copy(bot).add(top).multiplyScalar(0.5);
    mesh.quaternion.setFromRotationMatrix(mat);
  }

  applyJointsToRig(joints, hands) {
    if (!this.mannequinGroup || !joints) return;

    for (const seg of SEGMENTS) {
      const pA = joints[seg.a];
      const pB = joints[seg.b];
      if (!pA || !pB) continue;
      if (this.segmentMeshes[seg.key]) {
        this.alignCylinder(this.segmentMeshes[seg.key], pA, pB, false);
      }
      if (this.boneMeshes[seg.key]) {
        this.alignCylinder(this.boneMeshes[seg.key], pA, pB, true);
      }
    }

    // Orient sculpted pelvis & ribcage
    this.orientTorsoBlock(this.pelvisMesh, joints.hips, joints.spine, joints.lHip, joints.rHip);
    this.orientTorsoBlock(this.chestMesh, joints.spine, joints.chest, joints.lShoulder, joints.rShoulder);
    this.orientTorsoBlock(this.abdomenMesh, joints.hips, joints.spine, joints.lHip, joints.rHip);

    // Orient sculpted feet flat toward toes
    for (const [side, ank, foot] of [
      ['left', joints.lAnkle, joints.lFoot],
      ['right', joints.rAnkle, joints.rFoot],
    ]) {
      const fg = this.footMeshes[side];
      if (!fg || !ank || !foot) continue;
      fg.position.set(ank.x, Math.max(0.024, (ank.y + foot.y) * 0.5 - 0.02), ank.z);
      const fwd = new THREE.Vector3(foot.x - ank.x, 0, foot.z - ank.z);
      if (fwd.lengthSq() > 1e-4) {
        fg.rotation.set(0, Math.atan2(fwd.x, fwd.z), 0);
      }
    }

    for (const [key] of JOINT_SPHERES) {
      const m = this.jointMeshes[key];
      const p = joints[key];
      if (m && p) m.position.set(p.x, p.y, p.z);
    }

    // Head with face direction
    if (this.headGroup && joints.head && joints.neck) {
      const hPos = new THREE.Vector3(joints.head.x, joints.head.y, joints.head.z);
      const nPos = new THREE.Vector3(joints.neck.x, joints.neck.y, joints.neck.z);
      this.headGroup.position.copy(hPos);
      const hUp = new THREE.Vector3().subVectors(hPos, nPos).normalize();
      if (joints.headFwd) {
        const hFwd = new THREE.Vector3(joints.headFwd.x, joints.headFwd.y, joints.headFwd.z).normalize();
        const hRight = new THREE.Vector3().crossVectors(hUp, hFwd).normalize();
        if (hRight.lengthSq() > 0.01) {
          const hFwdOrtho = new THREE.Vector3().crossVectors(hRight, hUp).normalize();
          this.headGroup.quaternion.setFromRotationMatrix(
            new THREE.Matrix4().makeBasis(hRight, hUp, hFwdOrtho)
          );
        }
      }
    }

    // Attach 3D articulated hands
    for (const side of ['left', 'right']) {
      const wristPos = side === 'left' ? joints.lWrist : joints.rWrist;
      const pts = hands?.[side];
      const bones = this.handMeshes[side];
      const jMeshes = this.handJointMeshes[side];
      const palm = this.handPalmMeshes[side];
      if (!pts || !wristPos) {
        if (palm) palm.visible = false;
        for (const m of bones) m.visible = false;
        for (const j of jMeshes) j.visible = false;
        continue;
      }
      const w0 = pts[0];
      const placed = pts.map((p) => ({
        x: wristPos.x + (p.x - w0.x),
        y: wristPos.y + (p.y - w0.y),
        z: wristPos.z + (p.z - w0.z),
      }));
      if (palm && placed.length >= 18) {
        const centerMcp = {
          x: (placed[5].x + placed[9].x + placed[13].x + placed[17].x) * 0.25,
          y: (placed[5].y + placed[9].y + placed[13].y + placed[17].y) * 0.25,
          z: (placed[5].z + placed[9].z + placed[13].z + placed[17].z) * 0.25,
        };
        const across = new THREE.Vector3(
          placed[5].x - placed[17].x,
          placed[5].y - placed[17].y,
          placed[5].z - placed[17].z
        );
        const along = new THREE.Vector3(
          centerMcp.x - placed[0].x,
          centerMcp.y - placed[0].y,
          centerMcp.z - placed[0].z
        );
        const width = Math.max(0.035, across.length());
        const length = Math.max(0.045, along.length());
        const xAxis = across.normalize();
        const yAxis = along.normalize();
        const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
        if (zAxis.lengthSq() > 0.01) {
          yAxis.crossVectors(zAxis, xAxis).normalize();
          palm.position.set(
            (placed[0].x + centerMcp.x) * 0.5,
            (placed[0].y + centerMcp.y) * 0.5,
            (placed[0].z + centerMcp.z) * 0.5
          );
          palm.quaternion.setFromRotationMatrix(
            new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
          );
          palm.scale.set(width * 0.62, length * 0.58, Math.min(width, length) * 0.24);
          palm.visible = true;
        } else {
          palm.visible = false;
        }
      } else if (palm) {
        palm.visible = false;
      }
      for (let i = 0; i < placed.length; i++) {
        jMeshes[i].visible = true;
        jMeshes[i].position.set(placed[i].x, placed[i].y, placed[i].z);
      }
      for (let i = 0; i < HAND_BONE_PAIRS.length; i++) {
        const [aIdx, bIdx] = HAND_BONE_PAIRS[i];
        this.alignCylinder(bones[i], placed[aIdx], placed[bIdx], false);
      }
    }
  }

  startRecording() {
    this.playing = false;
    this.recordFrames = [];
    this.recording = true;
    this.recordStartTs = performance.now();
    this.lastRecordTs = 0;
  }

  stopRecording() {
    this.recording = false;
    this.playIndex = 0;
    return this.recordFrames.length;
  }

  clearRecording() {
    this.recording = false;
    this.playing = false;
    this.recordFrames = [];
    this.playIndex = 0;
  }

  togglePlayback() {
    if (this.recordFrames.length === 0) return false;
    this.recording = false;
    this.playing = !this.playing;
    this.lastPlayTs = performance.now();
    return this.playing;
  }

  scrubTo(index) {
    if (this.recordFrames.length === 0) return;
    this.playing = false;
    const i = THREE.MathUtils.clamp(Math.round(index), 0, this.recordFrames.length - 1);
    this.playIndex = i;
    const fr = this.recordFrames[i];
    this.applyJointsToRig(fr.joints, fr.hands || { left: null, right: null });
    this.dirty = true;
  }

  getFrames() {
    return this.recordFrames;
  }
}
