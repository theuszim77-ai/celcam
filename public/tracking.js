import {
  FilesetResolver,
  PoseLandmarker,
  HandLandmarker,
  FaceLandmarker,
  ObjectDetector,
} from '/vendor/mediapipe/vision_bundle.mjs';
import { LandmarkListSmoother } from '/filters.js';

const STORAGE_KEY = 'celcam_tracking_settings_v2';

const DEFAULT_SETTINGS = {
  pose: false,
  hands: false,
  face: false,
  objects: false,
  motion: false,
  poseQuality: 'full', // 'full' (padrão: 33 pts precisos) | 'lite' (emergência)
  showSkeleton: true,
  skeletonOnly: false,
  showJoints: true,
  showFaceMesh: false,
  showLabels: true,
  colorTheme: 'neon', // neon | matrix | blue | orange | white
  thickness: 2.5,
};

const THEMES = {
  neon: {
    poseBone: '#38bdf8',
    poseJoint: '#f8fafc',
    leftHand: '#22d3ee',
    rightHand: '#34d399',
    faceContour: '#c084fc',
    faceMesh: 'rgba(192, 132, 252, 0.34)',
    iris: '#fde047',
    objectBox: '#fbbf24',
    motionBox: '#fb7185',
  },
  matrix: {
    poseBone: '#22c55e',
    poseJoint: '#bbf7d0',
    leftHand: '#4ade80',
    rightHand: '#10b981',
    faceContour: '#86efac',
    faceMesh: 'rgba(74, 222, 128, 0.3)',
    iris: '#ecfccb',
    objectBox: '#34d399',
    motionBox: '#a3e635',
  },
  blue: {
    poseBone: '#60a5fa',
    poseJoint: '#eff6ff',
    leftHand: '#38bdf8',
    rightHand: '#818cf8',
    faceContour: '#93c5fd',
    faceMesh: 'rgba(96, 165, 250, 0.32)',
    iris: '#bae6fd',
    objectBox: '#38bdf8',
    motionBox: '#818cf8',
  },
  orange: {
    poseBone: '#fb923c',
    poseJoint: '#fff7ed',
    leftHand: '#f59e0b',
    rightHand: '#f97316',
    faceContour: '#fdba74',
    faceMesh: 'rgba(251, 146, 60, 0.3)',
    iris: '#fef08a',
    objectBox: '#fbbf24',
    motionBox: '#f43f5e',
  },
  white: {
    poseBone: '#f1f5f9',
    poseJoint: '#ffffff',
    leftHand: '#e2e8f0',
    rightHand: '#cbd5e1',
    faceContour: '#f8fafc',
    faceMesh: 'rgba(241, 245, 249, 0.25)',
    iris: '#ffffff',
    objectBox: '#f8fafc',
    motionBox: '#94a3b8',
  },
};

// Classic anatomical connections
const POSE_CONNECTIONS = [
  // Face mini
  [0, 1], [1, 2], [2, 3], [3, 7],
  [0, 4], [4, 5], [5, 6], [6, 8],
  [9, 10],
  // Torso
  [11, 12], [11, 23], [12, 24], [23, 24],
  // Arms
  [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  // Legs
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
  [24, 26], [26, 28], [28, 30], [28, 32], [30, 32],
];

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17], // Pinky
];

const FACE_LABEL_PT = {
  person: 'pessoa',
  'cell phone': 'celular',
  bottle: 'garrafa',
  cup: 'copo',
  chair: 'cadeira',
  couch: 'sofá',
  laptop: 'notebook',
  mouse: 'mouse',
  keyboard: 'teclado',
  tv: 'monitor/TV',
  book: 'livro',
  clock: 'relógio',
  backpack: 'mochila',
  handbag: 'bolsa',
  cat: 'gato',
  dog: 'cachorro',
  bird: 'pássaro',
  car: 'carro',
  bicycle: 'bicicleta',
  remote: 'controle',
  scissors: 'tesoura',
  'potted plant': 'planta',
  bowl: 'tigela',
  glasses: 'óculos',
  bed: 'cama',
  'dining table': 'mesa',
  umbrella: 'guarda-chuva',
  tie: 'gravata',
};

function translateCategory(label) {
  return FACE_LABEL_PT[label] || label;
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {}
}

export class CelCamTracker {
  constructor(opts = {}) {
    this.canvas = opts.canvas;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.getSource = opts.getSource; // () => ({ el, width, height, kind: 'video'|'img'|'canvas', seq? })
    this.isMirrored = opts.isMirrored || (() => false);
    this.onStats = opts.onStats || (() => {});
    this.onStatus = opts.onStatus || (() => {});
    this.onSettingsChange = opts.onSettingsChange || (() => {});
    this.onPoseData = opts.onPoseData || (() => {});

    this.settings = loadSettings();
    this.visionFileset = null;
    this.visionFilesetPromise = null;
    this.models = {
      pose: null,
      hands: null,
      face: null,
      objects: null,
    };
    this.loading = {
      pose: false,
      hands: false,
      face: false,
      objects: false,
    };
    this.loadErrors = {};
    this.rafId = null;
    this.running = false;
    this.lastVideoTime = -1;
    this.lastTimestamp = 0;
    this.lastObjectTs = 0;
    this.lastStatsEmitTs = 0;
    this.lastPoseResult = null;
    this.lastHandResult = null;
    this.lastFaceResult = null;
    this.lastObjectResult = { detections: [] };
    this.lastFrameError = '';
    this.faceTessellationConns = null;
    this.faceContourConns = null;
    this.faceIrisConns = null;

    // Intermediate canvases so MJPEG <img> always works reliably with MediaPipe
    // WebGL, and so all models share a capped 960px input instead of uploading
    // full-resolution frames repeatedly on the main thread.
    this.inputCanvas = document.createElement('canvas');
    this.inputCtx = this.inputCanvas.getContext('2d');
    this.detailCanvas = document.createElement('canvas');
    this.detailCtx = this.detailCanvas.getContext('2d');
    this.poseInput = null;
    this.detailInput = null;
    // Fingerprint 32x18 para detectar "frame novo" em MJPEG (<img> não tem
    // currentTime como o <video>) e não re-inferir a mesma imagem no rAF.
    this.fingerprintCanvas = document.createElement('canvas');
    this.fingerprintCanvas.width = 32;
    this.fingerprintCanvas.height = 18;
    this.fingerprintCtx = this.fingerprintCanvas.getContext('2d', { willReadFrequently: true });
    this.lastSourceKey = '';
    this.lastInferRoundTs = 0;
    this.lastCanvasSeq = -1;
    this.hasDrawn = false;
    this.drawDirty = true;
    this.cachedPoseSmoothed = null;
    this.cachedPoseRawRef = null;
    this.cachedHandSmoothed = null;
    this.handSmoothersByKey = {};
    this.poseDataEnabled = false;
    this.inferErrorMsg = '';

    // One-Euro smoothers: cutoff maior = menos atraso percebido (mais snappy).
    // Pose com beta maior acompanha movimento rápido; mãos com cutoff maior
    // porque dedos mudam direção o tempo todo.
    this.pose2DSmoothers = [
      new LandmarkListSmoother({ minCutoff: 1.8, beta: 0.9 }),
      new LandmarkListSmoother({ minCutoff: 1.8, beta: 0.9 }),
    ];
    this.hand2DSmoothers = [
      new LandmarkListSmoother({ minCutoff: 3.2, beta: 0.9 }),
      new LandmarkListSmoother({ minCutoff: 3.2, beta: 0.9 }),
    ];
    // Escalonamento de inferência (perf): com vários modelos ativos, nem tudo
    // roda a cada frame — pose é prioridade, mãos/rosto/objetos alternam.
    this.frameSeq = 0;
    this.inferEmaMs = 0;
    this.inferEmaByModel = { pose: 0, hands: 0, face: 0, objects: 0 };
    this.lastInferTs = { pose: 0, hands: 0, face: 0, objects: 0 };
    this.inferPlan = null;
    this.inferPlanFrame = -1;
    this.currentPoseModelQuality = null;

    // Motion tracking buffer
    this.motionCanvas = document.createElement('canvas');
    this.motionCanvas.width = 160;
    this.motionCanvas.height = 90;
    this.motionCtx = this.motionCanvas.getContext('2d', { willReadFrequently: true });
    this.prevGray = null;
    this.lastMotionTs = 0;
    this.lastMotionResult = { percent: 0, boxes: [] };

    // Cached summary
    this.summary = {
      poseCount: 0,
      poseHint: '',
      handCount: 0,
      handLabels: [],
      faceCount: 0,
      faceExpressions: [],
      objectCount: 0,
      objectLabels: [],
      motionPercent: 0,
      trackingFps: 0,
    };
    this.fpsCounter = { frames: 0, lastTs: performance.now() };
  }

  hasAnyTracking() {
    const s = this.settings;
    return Boolean(s.pose || s.hands || s.face || s.objects || s.motion);
  }

  getSettings() {
    return { ...this.settings };
  }

  getLoadingState() {
    return { ...this.loading };
  }

  async ensureFileset() {
    if (this.visionFileset) return this.visionFileset;
    if (!this.visionFilesetPromise) {
      this.visionFilesetPromise = FilesetResolver.forVisionTasks('/vendor/mediapipe/wasm')
        .then((fs) => {
          this.visionFileset = fs;
          return fs;
        })
        .catch((err) => {
          this.visionFilesetPromise = null;
          throw err;
        });
    }
    return this.visionFilesetPromise;
  }

  async createWithFallback(createFn, modelLabel) {
    const fileset = await this.ensureFileset();
    try {
      return await createFn(fileset, 'GPU');
    } catch (gpuErr) {
      console.warn(`[Tracking] GPU falhou para ${modelLabel}, usando CPU:`, gpuErr?.message || gpuErr);
      return await createFn(fileset, 'CPU');
    }
  }

  async ensureModel(key) {
    if (key === 'motion') return true;
    if (this.models[key]) return true;
    if (this.loading[key]) return false;

    this.loading[key] = true;
    delete this.loadErrors[key];
    this.onStatus(key, 'loading');

    try {
      if (key === 'pose') {
        const quality = this.settings.poseQuality === 'lite' ? 'lite' : 'full';
        const modelPath =
          quality === 'lite'
            ? '/models/pose_landmarker_lite.task'
            : '/models/pose_landmarker_full.task';
        this.models.pose = await this.createWithFallback(
          (fs, delegate) =>
            PoseLandmarker.createFromOptions(fs, {
              baseOptions: { modelAssetPath: modelPath, delegate },
              runningMode: 'VIDEO',
              numPoses: 2,
              minPoseDetectionConfidence: 0.4,
              minPosePresenceConfidence: 0.4,
              minTrackingConfidence: 0.4,
            }),
          `Pose (${quality})`
        );
        this.currentPoseModelQuality = quality;
      } else if (key === 'hands') {
        this.models.hands = await this.createWithFallback(
          (fs, delegate) =>
            HandLandmarker.createFromOptions(fs, {
              baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
              runningMode: 'VIDEO',
              numHands: 2,
              minHandDetectionConfidence: 0.35,
              minHandPresenceConfidence: 0.35,
              minTrackingConfidence: 0.35,
            }),
          'Mãos'
        );
      } else if (key === 'face') {
        this.models.face = await this.createWithFallback(
          (fs, delegate) =>
            FaceLandmarker.createFromOptions(fs, {
              baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate },
              runningMode: 'VIDEO',
              numFaces: 2,
              outputFaceBlendshapes: true,
              minFaceDetectionConfidence: 0.35,
              minFacePresenceConfidence: 0.35,
              minTrackingConfidence: 0.35,
            }),
          'Rosto'
        );
      } else if (key === 'objects') {
        this.models.objects = await this.createWithFallback(
          (fs, delegate) =>
            ObjectDetector.createFromOptions(fs, {
              baseOptions: { modelAssetPath: '/models/efficientdet_lite0.tflite', delegate },
              runningMode: 'VIDEO',
              scoreThreshold: 0.42,
              maxResults: 8,
            }),
          'Objetos'
        );
      }

      this.loading[key] = false;
      this.onStatus(key, 'ready');
      return true;
    } catch (err) {
      this.loading[key] = false;
      this.loadErrors[key] = err?.message || String(err);
      console.error(`[Tracking] Erro ao carregar ${key}:`, err);
      this.onStatus(key, 'error', this.loadErrors[key]);
      return false;
    }
  }

  async updateSetting(key, value) {
    this.drawDirty = true;
    this.settings[key] = value;
    saveSettings(this.settings);
    this.onSettingsChange(this.getSettings());

    // Reload pose model dynamically if quality changed (full <-> lite)
    if (key === 'poseQuality' && this.currentPoseModelQuality !== value) {
      if (this.models.pose) {
        try { this.models.pose.close(); } catch {}
        this.models.pose = null;
      }
      this.currentPoseModelQuality = null;
      if (this.settings.pose) {
        await this.ensureModel('pose');
      }
    }

    if (value && ['pose', 'hands', 'face', 'objects'].includes(key)) {
      const ok = await this.ensureModel(key);
      if (!ok) {
        this.settings[key] = false;
        saveSettings(this.settings);
        this.onSettingsChange(this.getSettings());
      }
    }

    if (this.hasAnyTracking()) {
      this.startLoop();
    } else {
      this.clearCanvas();
      this.summary = {
        poseCount: 0,
        poseHint: '',
        handCount: 0,
        handLabels: [],
        faceCount: 0,
        faceExpressions: [],
        objectCount: 0,
        objectLabels: [],
        motionPercent: 0,
        trackingFps: 0,
      };
      this.onStats(this.summary, false);
    }
  }

  async applyBulkSettings(partial) {
    this.drawDirty = true;
    Object.assign(this.settings, partial);
    saveSettings(this.settings);
    this.onSettingsChange(this.getSettings());

    const toLoad = ['pose', 'hands', 'face', 'objects'].filter((k) => this.settings[k] && !this.models[k]);
    const results = await Promise.all(toLoad.map((k) => this.ensureModel(k).then((ok) => [k, ok])));
    let changed = false;
    for (const [k, ok] of results) {
      if (!ok) {
        this.settings[k] = false;
        changed = true;
      }
    }
    if (changed) {
      saveSettings(this.settings);
      this.onSettingsChange(this.getSettings());
    }

    if (this.hasAnyTracking()) {
      this.startLoop();
    } else {
      this.clearCanvas();
      this.onStats(this.summary, false);
    }
  }

  syncFromStorage() {
    const fresh = loadSettings();
    const prev = this.settings;
    this.drawDirty = true;
    this.settings = fresh;
    this.onSettingsChange(this.getSettings());
    const toLoad = ['pose', 'hands', 'face', 'objects'].filter((k) => fresh[k] && !this.models[k]);
    if (toLoad.length > 0) {
      Promise.all(toLoad.map((k) => this.ensureModel(k))).then(() => {
        if (this.hasAnyTracking()) this.startLoop();
      });
    } else if (this.hasAnyTracking()) {
      this.startLoop();
    } else if (prev !== fresh) {
      this.clearCanvas();
      this.onStats(this.summary, false);
    }
  }

  async preloadEnabledModels() {
    const toLoad = ['pose', 'hands', 'face', 'objects'].filter((k) => this.settings[k]);
    if (toLoad.length === 0) return;
    await Promise.all(toLoad.map((k) => this.ensureModel(k)));
    if (this.hasAnyTracking()) this.startLoop();
  }

  startLoop() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.processFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearCanvas();
  }

  clearCanvas() {
    if (!this.canvas || !this.ctx) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.settings.skeletonOnly) {
      this.ctx.fillStyle = '#03050a';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  computeContainRect(cw, ch, vw, vh) {
    const videoRatio = vw / vh;
    const boxRatio = cw / ch;
    let drawW = cw;
    let drawH = ch;
    let drawX = 0;
    let drawY = 0;
    if (videoRatio > boxRatio) {
      drawW = cw;
      drawH = cw / videoRatio;
      drawY = (ch - drawH) / 2;
    } else {
      drawH = ch;
      drawW = ch * videoRatio;
      drawX = (cw - drawW) / 2;
    }
    return { drawX, drawY, drawW, drawH };
  }

  drawTextUnmirrored(text, x, y, bgColor = 'rgba(7, 10, 18, 0.78)', fgColor = '#f8fafc', fontSize = 12) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = 6;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + 8;

    ctx.translate(x, y);
    if (this.isMirrored()) {
      ctx.scale(-1, 1);
    }

    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 6);
    ctx.fill();

    ctx.fillStyle = fgColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0.5);
    ctx.restore();
  }

  detectMotion(sourceEl, nowMs) {
    if (nowMs - this.lastMotionTs < 85) return this.lastMotionResult;
    this.lastMotionTs = nowMs;

    const mw = this.motionCanvas.width;
    const mh = this.motionCanvas.height;
    this.motionCtx.drawImage(sourceEl, 0, 0, mw, mh);
    const data = this.motionCtx.getImageData(0, 0, mw, mh).data;
    const gray = new Uint8Array(mw * mh);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    }

    if (!this.prevGray) {
      this.prevGray = gray;
      return { percent: 0, boxes: [] };
    }

    const cell = 10; // 16x9 grid
    const cols = Math.floor(mw / cell);
    const rows = Math.floor(mh / cell);
    let movedPixels = 0;
    const activeCells = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let hits = 0;
        for (let y = r * cell; y < (r + 1) * cell; y++) {
          for (let x = c * cell; x < (c + 1) * cell; x++) {
            const idx = y * mw + x;
            if (Math.abs(gray[idx] - this.prevGray[idx]) > 26) {
              hits++;
              movedPixels++;
            }
          }
        }
        if (hits > 14) {
          activeCells.push({ c, r });
        }
      }
    }

    this.prevGray = gray;

    // Group adjacent cells into bounding boxes
    const visited = new Set();
    const boxes = [];
    const keyOf = (c, r) => `${c},${r}`;
    const cellSet = new Set(activeCells.map((a) => keyOf(a.c, a.r)));

    for (const start of activeCells) {
      const sk = keyOf(start.c, start.r);
      if (visited.has(sk)) continue;
      const queue = [start];
      visited.add(sk);
      let minC = start.c, maxC = start.c, minR = start.r, maxR = start.r;
      let count = 0;

      while (queue.length > 0) {
        const cur = queue.shift();
        count++;
        minC = Math.min(minC, cur.c);
        maxC = Math.max(maxC, cur.c);
        minR = Math.min(minR, cur.r);
        maxR = Math.max(maxR, cur.r);
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nc = cur.c + dc;
            const nr = cur.r + dr;
            const nk = keyOf(nc, nr);
            if (cellSet.has(nk) && !visited.has(nk)) {
              visited.add(nk);
              queue.push({ c: nc, r: nr });
            }
          }
        }
      }

      if (count >= 2) {
        boxes.push({
          x: (minC * cell) / mw,
          y: (minR * cell) / mh,
          w: ((maxC - minC + 1) * cell) / mw,
          h: ((maxR - minR + 1) * cell) / mh,
        });
      }
    }

    const percent = Math.min(100, Math.round((movedPixels / (mw * mh)) * 220));
    this.lastMotionResult = { percent, boxes: boxes.slice(0, 8) };
    return this.lastMotionResult;
  }

  analyzeHandGesture(lm, handedness) {
    // Compare tips vs PIP/MCP joints
    const wrist = lm[0];
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const thumbOpen = dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.12;
    const indexOpen = lm[8].y < lm[6].y;
    const middleOpen = lm[12].y < lm[10].y;
    const ringOpen = lm[16].y < lm[14].y;
    const pinkyOpen = lm[20].y < lm[18].y;
    const count = [thumbOpen, indexOpen, middleOpen, ringOpen, pinkyOpen].filter(Boolean).length;

    let gesture = `${count} dedos`;
    if (count === 0) gesture = 'Punho ✊';
    else if (count === 5) gesture = 'Mão aberta ✋';
    else if (indexOpen && middleOpen && !ringOpen && !pinkyOpen) gesture = 'Paz ✌️';
    else if (indexOpen && !middleOpen && !ringOpen && !pinkyOpen && !thumbOpen) gesture = 'Apontando ☝️';
    else if (thumbOpen && !indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
      gesture = lm[4].y < wrist.y ? 'Joinha 👍' : 'Polegar baixo 👎';
    } else if (indexOpen && pinkyOpen && !middleOpen && !ringOpen) gesture = 'Rock 🤘';

    const side = handedness === 'Left' ? 'Esq' : (handedness === 'Right' ? 'Dir' : 'Mão');
    return `${side}: ${gesture}`;
  }

  analyzeFaceExpressions(blendshapes) {
    if (!blendshapes || !blendshapes.categories) return [];
    const scores = {};
    for (const c of blendshapes.categories) {
      scores[c.categoryName] = c.score;
    }
    const found = [];
    const smile = Math.max(scores.mouthSmileLeft || 0, scores.mouthSmileRight || 0);
    const jaw = scores.jawOpen || 0;
    const blinkL = scores.eyeBlinkLeft || 0;
    const blinkR = scores.eyeBlinkRight || 0;
    const browUp = scores.browInnerUp || 0;
    const frown = Math.max(scores.mouthFrownLeft || 0, scores.mouthFrownRight || 0);
    const pucker = scores.mouthPucker || 0;

    if (smile > 0.42) found.push(`Sorriso ${Math.round(smile * 100)}%`);
    if (jaw > 0.42) found.push(`Boca aberta ${Math.round(jaw * 100)}%`);
    if (blinkL > 0.52 && blinkR > 0.52) found.push('Olhos fechados');
    else if (blinkL > 0.55) found.push('Piscou (E)');
    else if (blinkR > 0.55) found.push('Piscou (D)');
    if (browUp > 0.45) found.push('Surpreso');
    if (frown > 0.4) found.push('Sério/Triste');
    if (pucker > 0.5) found.push('Biquinho');
    return found.slice(0, 3);
  }

  analyzePoseHint(lm) {
    if (!lm || lm.length < 25) return '';
    const ls = lm[11], rs = lm[12], lw = lm[15], rw = lm[16], nose = lm[0];
    const leftUp = lw.y < ls.y - 0.08;
    const rightUp = rw.y < rs.y - 0.08;
    if (leftUp && rightUp) return 'Braços levantados';
    if (leftUp || rightUp) return '1 braço levantado';
    if (Math.abs(ls.y - rs.y) > 0.08) return 'Ombros inclinados';
    if (nose.y < Math.min(ls.y, rs.y) - 0.04) return 'Postura ereta';
    return 'Corpo detectado';
  }

  drawConnections(landmarks, connections, rect, color, lineWidth, glow = false) {
    const ctx = this.ctx;
    const buildPath = () => {
      ctx.beginPath();
      for (const [a, b] of connections) {
        const p1 = landmarks[a];
        const p2 = landmarks[b];
        if (!p1 || !p2) continue;
        if (p1.visibility !== undefined && p1.visibility < 0.1) continue;
        if (p2.visibility !== undefined && p2.visibility < 0.1) continue;
        ctx.moveTo(rect.drawX + p1.x * rect.drawW, rect.drawY + p1.y * rect.drawH);
        ctx.lineTo(rect.drawX + p2.x * rect.drawW, rect.drawY + p2.y * rect.drawH);
      }
    };
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Glow via 2º traço largo translúcido (barato) em vez de shadowBlur,
    // que força blur em software por traço e era o maior custo de desenho.
    if (glow) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = lineWidth * 2.8;
      buildPath();
      ctx.stroke();
      ctx.restore();
    }
    ctx.lineWidth = lineWidth;
    buildPath();
    ctx.stroke();
    ctx.restore();
  }

  drawJoints(landmarks, rect, color, radius) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const p of landmarks) {
      if (p.visibility !== undefined && p.visibility < 0.1) continue;
      ctx.moveTo(rect.drawX + p.x * rect.drawW + radius, rect.drawY + p.y * rect.drawH);
      ctx.arc(rect.drawX + p.x * rect.drawW, rect.drawY + p.y * rect.drawH, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  // Orçamento de inferência por tempo (não mais por % do frame, que coincidia
  // e somava os 4 modelos no mesmo tick): a pose é prioritária (com intervalo
  // adaptativo se o EMA dela estiver alto) e no máximo UM modelo secundário
  // roda por frame novo — mãos >=70ms, rosto >=120ms, objetos >=220ms.
  planInference(nowMs) {
    const active = ['pose', 'hands', 'face', 'objects'].filter(
      (k) => this.settings[k] && this.models[k]
    );
    const plan = { pose: false, hands: false, face: false, objects: false };
    if (active.length <= 1) {
      for (const k of active) plan[k] = true;
    } else {
      if (active.includes('pose')) {
        // Intervalo adaptativo com piso: mesmo lento, a pose nunca espera
        // mais que 100ms (o esqueleto não pode "pescar" parado).
        const emaPose = this.inferEmaByModel.pose || 0;
        const poseInterval = emaPose > 75 ? 100 : emaPose > 45 ? 66 : 0;
        plan.pose = nowMs - this.lastInferTs.pose >= poseInterval;
      }
      const intervals = { hands: 70, face: 120, objects: 220 };
      const due = ['hands', 'face', 'objects']
        .filter((k) => active.includes(k) && nowMs - this.lastInferTs[k] >= intervals[k])
        .sort((a, b) =>
          (nowMs - this.lastInferTs[b]) / intervals[b] -
          (nowMs - this.lastInferTs[a]) / intervals[a]
        );
      if (due.length > 0) plan[due[0]] = true;
    }
    this.inferPlan = plan;
    this.inferPlanFrame = this.frameSeq;
  }

  shouldInfer(key) {
    if (this.inferPlan && this.inferPlanFrame === this.frameSeq) {
      return Boolean(this.inferPlan[key]);
    }
    return true;
  }

  timedDetect(key, fn, fallback = null) {
    const t0 = performance.now();
    try {
      const out = fn();
      const dt = performance.now() - t0;
      this.inferEmaMs = this.inferEmaMs === 0 ? dt : this.inferEmaMs * 0.8 + dt * 0.2;
      const prev = this.inferEmaByModel[key] || 0;
      this.inferEmaByModel[key] = prev === 0 ? dt : prev * 0.8 + dt * 0.2;
      this.lastInferTs[key] = t0;
      return out;
    } catch (err) {
      // Um modelo que falha não derruba os demais nem descarta o último resultado bom.
      this.inferErrorMsg = err?.message || String(err);
      console.warn(`[Tracking infer ${key}]`, this.inferErrorMsg);
      return fallback;
    }
  }

  setPoseDataEnabled(flag) {
    this.poseDataEnabled = Boolean(flag);
  }

  // Hash barato (amostra 32x18) para saber se o <img> MJPEG já tem frame novo.
  fingerprintOf(src) {
    try {
      this.fingerprintCtx.drawImage(src.el, 0, 0, 32, 18);
      const data = this.fingerprintCtx.getImageData(0, 0, 32, 18).data;
      let h = 2166136261;
      for (let i = 0; i < data.length; i += 28) {
        h ^= data[i];
        h = Math.imul(h, 16777619);
        h ^= data[i + 1];
        h = Math.imul(h, 16777619);
      }
      return `${src.width}x${src.height}:${h >>> 0}`;
    } catch {
      return `${src.width}x${src.height}:?${performance.now() | 0}`;
    }
  }

  // Entrada reduzida e compartilhada: pose em 640px, detalhe (mãos/rosto/
  // objetos) em 960px no lado maior. Para <video> pequeno, passa o próprio
  // elemento (caminho GPU direto); MJPEG sempre via canvas.
  prepareInferInput(src, canvas, ctx, maxEdge) {
    if (src.kind === 'video' && src.width <= maxEdge && src.height <= maxEdge) {
      return src.el;
    }
    const scale = Math.min(1, maxEdge / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(src.el, 0, 0, w, h);
    return canvas;
  }

  processFrame() {
    if (!this.canvas || !this.ctx) return;
    if (!this.hasAnyTracking()) {
      this.clearCanvas();
      return;
    }

    const src = this.getSource();
    if (!src || !src.el || !src.width || !src.height) {
      this.clearCanvas();
      const now = performance.now();
      if (now - this.lastStatsEmitTs >= 400) {
        this.lastStatsEmitTs = now;
        this.onStats({ ...this.summary, waitingVideo: true, lastError: this.lastFrameError }, true);
      }
      return;
    }

    // Dedup de frames: em MJPEG (<img>), o rAF roda a 60Hz sobre a mesma
    // imagem de ~20fps — sem isto, a mesma foto era re-inferida 3-6x.
    // Sem frame novo (e sem mudança de setting/resize), mantém o canvas
    // anterior: nem copia, nem infere, nem redesenha/refiltra.
    const nowEarly = performance.now();
    let isNewSourceFrame;
    if (src.kind === 'video') {
      isNewSourceFrame = src.el.readyState >= 2 && src.el.currentTime !== this.lastVideoTime;
    } else if (src.kind === 'img') {
      const fpKey = this.fingerprintOf(src);
      isNewSourceFrame =
        fpKey !== this.lastSourceKey || nowEarly - this.lastInferRoundTs >= 150;
      if (isNewSourceFrame) {
        this.lastSourceKey = fpKey;
        this.lastInferRoundTs = nowEarly;
      }
    } else if (src.kind === 'canvas') {
      // Frame novo do relay WebSocket = seq incrementado pelo pc.js.
      isNewSourceFrame = src.seq !== this.lastCanvasSeq;
      if (isNewSourceFrame) this.lastCanvasSeq = src.seq;
    } else {
      isNewSourceFrame = true;
    }
    const parentEl = this.canvas.parentElement;
    const sizeChanged = Boolean(parentEl) &&
      (parentEl.clientWidth !== this._lastCw || parentEl.clientHeight !== this._lastCh);
    if (!isNewSourceFrame && this.hasDrawn && !this.drawDirty && !sizeChanged) {
      if (nowEarly - this.lastStatsEmitTs >= 250) {
        this.lastStatsEmitTs = nowEarly;
        this.onStats(this.summary, true);
      }
      return;
    }

    // Cap at 960px: retains useful detail while avoiding a large GPU/CPU spike
    // from 1080p camera input when Full pose and secondary models are enabled.
    this.poseInput = this.prepareInferInput(src, this.inputCanvas, this.inputCtx, 960);
    this.detailInput = this.prepareInferInput(src, this.detailCanvas, this.detailCtx, 960);
    const inferW = this.detailInput === src.el ? src.width : this.detailInput.width;
    const inferH = this.detailInput === src.el ? src.height : this.detailInput.height;

    // Resize canvas cleanly to match container CSS pixels
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const parent = this.canvas.parentElement;
    const cw = parent ? parent.clientWidth : src.width;
    const ch = parent ? parent.clientHeight : src.height;
    this._lastCw = cw; this._lastCh = ch;
    const targetW = Math.max(1, Math.round(cw * dpr));
    const targetH = Math.max(1, Math.round(ch * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background: transparent over video, OR solid dark when "Só Esqueleto" is active
    if (this.settings.skeletonOnly) {
      ctx.fillStyle = '#03050a';
      ctx.fillRect(0, 0, cw, ch);
      // Subtle grid on mocap mode
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x < cw; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, ch); }
      for (let y = 0; y < ch; y += 48) { ctx.moveTo(0, y); ctx.lineTo(cw, y); }
      ctx.stroke();
    } else {
      ctx.clearRect(0, 0, cw, ch);
    }

    const rect = this.computeContainRect(cw, ch, src.width, src.height);
    const theme = THEMES[this.settings.colorTheme] || THEMES.neon;
    const lw = Number(this.settings.thickness) || 2.5;
    const jointR = Math.max(2.6, lw * 1.25);

    const nowMs = performance.now();
    // MediaPipe VIDEO mode requires strictly increasing INTEGER timestamps (ms)
    const canRunNewVideo = isNewSourceFrame;
    let ts = this.lastTimestamp;
    if (canRunNewVideo) {
      this.frameSeq++;
      this.planInference(nowMs);
      if (src.kind === 'video') this.lastVideoTime = src.el.currentTime;
      ts = Math.max(Math.round(nowMs), this.lastTimestamp + 1);
      this.lastTimestamp = ts;
    }

    const newSummary = {
      poseCount: 0,
      poseHint: '',
      handCount: 0,
      handLabels: [],
      faceCount: 0,
      faceExpressions: [],
      objectCount: 0,
      objectLabels: [],
      motionPercent: 0,
      trackingFps: this.summary.trackingFps,
      inferMs: Math.round(this.inferEmaMs),
      inferPoseMs: Math.round(this.inferEmaByModel.pose || 0),
      waitingVideo: false,
      lastError: '',
    };

    try {
      // 1. Motion tracking (always instant, 100% local)
      if (this.settings.motion) {
        const motionRes = this.detectMotion(this.poseInput, nowMs);
        newSummary.motionPercent = motionRes.percent;
        for (const box of motionRes.boxes) {
          const x = rect.drawX + box.x * rect.drawW;
          const y = rect.drawY + box.y * rect.drawH;
          const w = box.w * rect.drawW;
          const h = box.h * rect.drawH;
          ctx.save();
          ctx.strokeStyle = theme.motionBox;
          ctx.lineWidth = Math.max(1.5, lw * 0.75);
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(x, y, w, h);
          ctx.fillStyle = theme.motionBox + '22';
          ctx.fillRect(x, y, w, h);
          ctx.restore();
        }
        if (this.settings.showLabels && motionRes.boxes.length > 0) {
          const b = motionRes.boxes[0];
          this.drawTextUnmirrored(
            `Movimento ${motionRes.percent}%`,
            rect.drawX + (b.x + b.w / 2) * rect.drawW,
            Math.max(14, rect.drawY + b.y * rect.drawH - 12),
            'rgba(136, 19, 55, 0.85)',
            '#ffe4e6',
            11
          );
        }
      }

      // 2. Pose Tracking (33 points + skeleton + One-Euro stabilization)
      if (this.settings.pose && this.models.pose) {
        let poseInferred = false;
        if ((canRunNewVideo && this.shouldInfer('pose')) || !this.lastPoseResult) {
          poseInferred = true;
          this.lastPoseResult = this.timedDetect(
            'pose',
            () => this.models.pose.detectForVideo(this.poseInput, ts),
            this.lastPoseResult
          );
        }
        const rawPoses = this.lastPoseResult?.landmarks || [];
        const tSec = nowMs / 1000;
        let poses;
        if (rawPoses.length === 0) {
          this.pose2DSmoothers.forEach((s) => s.reset());
          this.cachedPoseSmoothed = null;
          this.cachedPoseRawRef = null;
          poses = rawPoses;
        } else if (poseInferred || this.cachedPoseRawRef !== rawPoses || !this.cachedPoseSmoothed) {
          // One-Euro só avança quando há inferência nova (re-filtrar o mesmo
          // ponto a cada RAF distorce a estimativa de velocidade).
          poses = rawPoses.map((lm, i) =>
            this.pose2DSmoothers[i] ? this.pose2DSmoothers[i].filter(lm, tSec) : lm
          );
          this.cachedPoseSmoothed = poses;
          this.cachedPoseRawRef = rawPoses;
        } else {
          poses = this.cachedPoseSmoothed;
        }
        newSummary.poseCount = poses.length;
        for (const lm of poses) {
          if (!newSummary.poseHint) newSummary.poseHint = this.analyzePoseHint(lm);
          if (this.settings.showSkeleton) {
            this.drawConnections(lm, POSE_CONNECTIONS, rect, theme.poseBone, lw * 1.25, true);
            if (this.settings.showJoints) {
              this.drawJoints(lm, rect, theme.poseJoint, jointR);
            }
          }
          if (this.settings.showLabels && lm[0]) {
            const hint = this.analyzePoseHint(lm);
            if (hint) {
              this.drawTextUnmirrored(
                hint,
                rect.drawX + lm[0].x * rect.drawW,
                Math.max(18, rect.drawY + lm[0].y * rect.drawH - 36),
                'rgba(7, 89, 133, 0.86)',
                '#e0f2fe',
                11
              );
            }
          }
        }
      }

      // 3. Hand Tracking (21 points x 2 + gestures + One-Euro stabilization)
      if (this.settings.hands && this.models.hands) {
        let handsInferred = false;
        if ((canRunNewVideo && this.shouldInfer('hands')) || !this.lastHandResult) {
          handsInferred = true;
          this.lastHandResult = this.timedDetect(
            'hands',
            () => this.models.hands.detectForVideo(this.detailInput, ts),
            this.lastHandResult
          );
        }
        const rawHands = this.lastHandResult?.landmarks || [];
        const tSec = nowMs / 1000;
        let hands;
        if (rawHands.length === 0) {
          Object.values(this.handSmoothersByKey).forEach((s) => s.reset());
          this.cachedHandSmoothed = null;
          hands = rawHands;
        } else if (handsInferred || !this.cachedHandSmoothed) {
          // Suavização só na inferência nova, indexada pela mão (Left/Right)
          // e não pela ordem de detecção — evita "troca de identidade"
          // quando uma mão sai de cena e a outra herda o estado dela.
          hands = rawHands.map((lm, i) => {
            const side = this.lastHandResult?.handedness?.[i]?.[0]?.categoryName || `idx${i}`;
            if (!this.handSmoothersByKey[side]) {
              this.handSmoothersByKey[side] = new LandmarkListSmoother({ minCutoff: 2.8, beta: 0.6 });
            }
            return this.handSmoothersByKey[side].filter(lm, tSec);
          });
          this.cachedHandSmoothed = hands;
        } else {
          hands = this.cachedHandSmoothed;
        }
        newSummary.handCount = hands.length;
        for (let i = 0; i < hands.length; i++) {
          const lm = hands[i];
          const handed = this.lastHandResult.handedness?.[i]?.[0]?.categoryName || '';
          const color = handed === 'Left' ? theme.leftHand : theme.rightHand;
          const gestureText = this.analyzeHandGesture(lm, handed);
          newSummary.handLabels.push(gestureText);

          if (this.settings.showSkeleton) {
            this.drawConnections(lm, HAND_CONNECTIONS, rect, color, lw);
            if (this.settings.showJoints) {
              this.drawJoints(lm, rect, '#ffffff', Math.max(2.2, jointR * 0.85));
            }
          }
          if (this.settings.showLabels && lm[0]) {
            this.drawTextUnmirrored(
              gestureText,
              rect.drawX + lm[0].x * rect.drawW,
              Math.min(ch - 14, rect.drawY + lm[0].y * rect.drawH + 22),
              'rgba(6, 78, 59, 0.88)',
              '#d1fae5',
              11
            );
          }
        }
      }

      // 4. Face Tracking (478 points + iris + expressions)
      if (this.settings.face && this.models.face) {
        if (!this.faceTessellationConns && FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
          this.faceTessellationConns = FaceLandmarker.FACE_LANDMARKS_TESSELATION.map((c) => [c.start, c.end]);
          this.faceContourConns = [
            FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,
            FaceLandmarker.FACE_LANDMARKS_LIPS,
            FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,
            FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
            FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
            FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
          ].filter(Boolean).map((s) => s.map((c) => [c.start, c.end]));
          this.faceIrisConns = [
            FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS,
            FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS,
          ].filter(Boolean).map((s) => s.map((c) => [c.start, c.end]));
        }

        if ((canRunNewVideo && this.shouldInfer('face')) || !this.lastFaceResult) {
          this.lastFaceResult = this.timedDetect(
            'face',
            () => this.models.face.detectForVideo(this.detailInput, ts),
            this.lastFaceResult
          );
        }
        const faces = this.lastFaceResult?.faceLandmarks || [];
        newSummary.faceCount = faces.length;
        for (let i = 0; i < faces.length; i++) {
          const lm = faces[i];
          const expr = this.analyzeFaceExpressions(this.lastFaceResult.faceBlendshapes?.[i]);
          if (expr.length && newSummary.faceExpressions.length === 0) {
            newSummary.faceExpressions = expr;
          }

          if (this.settings.showSkeleton) {
            if (this.settings.showFaceMesh && this.faceTessellationConns) {
              this.drawConnections(lm, this.faceTessellationConns, rect, theme.faceMesh, 0.85);
            }
            for (const set of (this.faceContourConns || [])) {
              this.drawConnections(lm, set, rect, theme.faceContour, Math.max(1.2, lw * 0.65));
            }
            for (const irisSet of (this.faceIrisConns || [])) {
              this.drawConnections(lm, irisSet, rect, theme.iris, Math.max(1.2, lw * 0.65));
            }
          }

          if (this.settings.showLabels && lm[10] && expr.length > 0) {
            this.drawTextUnmirrored(
              expr.join(' · '),
              rect.drawX + lm[10].x * rect.drawW,
              Math.max(14, rect.drawY + lm[10].y * rect.drawH - 20),
              'rgba(88, 28, 135, 0.88)',
              '#f3e8ff',
              11
            );
          }
        }
      }
      // 5. Object Detection (por último: é o secundário mais pesado; plano por tempo + throttle 120ms)
      if (this.settings.objects && this.models.objects) {
        if (canRunNewVideo && this.shouldInfer('objects') && nowMs - this.lastObjectTs > 120) {
          this.lastObjectTs = nowMs;
          this.lastObjectResult = this.timedDetect(
            'objects',
            () => this.models.objects.detectForVideo(this.detailInput, ts),
            this.lastObjectResult
          );
        }
        const dets = this.lastObjectResult?.detections || [];
        newSummary.objectCount = dets.length;
        for (const d of dets) {
          const cat = d.categories?.[0];
          const label = cat ? translateCategory(cat.categoryName) : 'objeto';
          const pct = cat ? Math.round(cat.score * 100) : 0;
          if (newSummary.objectLabels.length < 4) {
            newSummary.objectLabels.push(`${label} ${pct}%`);
          }
          const bb = d.boundingBox;
          if (!bb) continue;
          const x = rect.drawX + (bb.originX / inferW) * rect.drawW;
          const y = rect.drawY + (bb.originY / inferH) * rect.drawH;
          const w = (bb.width / inferW) * rect.drawW;
          const h = (bb.height / inferH) * rect.drawH;

          ctx.save();
          ctx.strokeStyle = theme.objectBox;
          ctx.lineWidth = Math.max(1.8, lw * 0.85);
          ctx.beginPath();
          ctx.roundRect(x, y, w, h, 8);
          ctx.stroke();
          ctx.restore();

          if (this.settings.showLabels) {
            this.drawTextUnmirrored(
              `${label} ${pct}%`,
              x + w / 2,
              Math.max(14, y - 12),
              'rgba(120, 53, 15, 0.88)',
              '#fef3c7',
              11
            );
          }
        }
      }


      newSummary.lastError = this.inferErrorMsg || '';
      this.inferErrorMsg = '';
      this.lastFrameError = '';
    } catch (err) {
      this.lastFrameError = err?.message || String(err);
      newSummary.lastError = this.lastFrameError;
      console.warn('[Tracking frame]', this.lastFrameError);
    }

    ctx.restore();
    this.hasDrawn = true;
    this.drawDirty = false;

    // Emit live 3D world landmarks (+ optional face head pose) to Blender-style 3D Studio viewer
    if (
      this.poseDataEnabled &&
      canRunNewVideo &&
      (this.lastPoseResult?.worldLandmarks?.[0] ||
        this.lastHandResult?.worldLandmarks?.length ||
        this.lastFaceResult?.faceLandmarks?.[0])
    ) {
      let faceHeadFwd = null;
      const flm = this.settings.face ? this.lastFaceResult?.faceLandmarks?.[0] : null;
      if (flm && flm[234] && flm[454] && flm[1] && flm[10] && flm[152]) {
        // Precise face forward vector derived from ear-to-ear & forehead-to-chin basis
        const lx = flm[234].x, ly = flm[234].y, lz = flm[234].z;
        const rx = flm[454].x, ry = flm[454].y, rz = flm[454].z;
        const tx = flm[10].x, ty = flm[10].y, tz = flm[10].z;
        const bx = flm[152].x, by = flm[152].y, bz = flm[152].z;
        const rvx = rx - lx, rvy = ry - ly, rvz = rz - lz;
        const uvx = tx - bx, uvy = ty - by, uvz = tz - bz;
        // Cross product (right x up) in image coords -> forward
        const fx = rvy * uvz - rvz * uvy;
        const fy = rvz * uvx - rvx * uvz;
        const fz = rvx * uvy - rvy * uvx;
        const flen = Math.hypot(fx, fy, fz) || 1;
        const signX = this.isMirrored() ? -1 : 1;
        faceHeadFwd = {
          x: (fx / flen) * signX,
          y: -(fy / flen),
          z: -(fz / flen),
        };
      }

      this.onPoseData({
        poseWorld: this.settings.pose ? (this.lastPoseResult?.worldLandmarks?.[0] || null) : null,
        poseNorm: this.settings.pose ? (this.lastPoseResult?.landmarks?.[0] || null) : null,
        handsWorld: this.settings.hands ? (this.lastHandResult?.worldLandmarks || []) : [],
        handsHandedness: this.settings.hands
          ? (this.lastHandResult?.handedness || []).map((h) => h?.[0]?.categoryName || '')
          : [],
        faceLandmarks: flm || null,
        faceHeadFwd,
        faceBlendshapes: this.settings.face ? (this.lastFaceResult?.faceBlendshapes?.[0] || null) : null,
        mirrored: this.isMirrored(),
        ts: Date.now(),
      });
    }

    // Update FPS & emit stats every 250ms
    this.fpsCounter.frames++;
    if (nowMs - this.fpsCounter.lastTs >= 1000) {
      this.summary.trackingFps = Math.round(
        (this.fpsCounter.frames * 1000) / (nowMs - this.fpsCounter.lastTs)
      );
      this.fpsCounter.frames = 0;
      this.fpsCounter.lastTs = nowMs;
    }
    newSummary.trackingFps = this.summary.trackingFps;
    this.summary = newSummary;

    if (nowMs - this.lastStatsEmitTs >= 250) {
      this.lastStatsEmitTs = nowMs;
      this.onStats(newSummary, true);
    }
  }
}
