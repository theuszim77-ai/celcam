// One-Euro Filter (Casiez et al., 2012) — gold standard for low-latency MoCap smoothing.
// Smooth & rock-steady when still, snappy & responsive during fast motion.

class LowPassFilter {
  constructor() {
    this.initialized = false;
    this.y = 0;
  }
  filter(value, alpha) {
    if (!this.initialized) {
      this.initialized = true;
      this.y = value;
      return value;
    }
    this.y = alpha * value + (1 - alpha) * this.y;
    return this.y;
  }
  reset() {
    this.initialized = false;
    this.y = 0;
  }
}

export class OneEuroFilter {
  constructor({ minCutoff = 1.4, beta = 0.04, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xFilter = new LowPassFilter();
    this.dxFilter = new LowPassFilter();
    this.lastTime = null;
  }

  alpha(cutoff, dt) {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / Math.max(1e-4, dt));
  }

  filter(value, tSeconds) {
    if (this.lastTime === null) {
      this.lastTime = tSeconds;
      this.dxFilter.filter(0, 1);
      return this.xFilter.filter(value, 1);
    }
    const dt = Math.max(1 / 180, Math.min(0.25, tSeconds - this.lastTime));
    this.lastTime = tSeconds;

    const prevX = this.xFilter.initialized ? this.xFilter.y : value;
    const dx = (value - prevX) / dt;
    const edx = this.dxFilter.filter(dx, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, this.alpha(cutoff, dt));
  }

  setParams({ minCutoff, beta } = {}) {
    if (typeof minCutoff === 'number') this.minCutoff = minCutoff;
    if (typeof beta === 'number') this.beta = beta;
  }

  reset() {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTime = null;
  }
}

export class Point3DSmoother {
  constructor(params = { minCutoff: 1.5, beta: 0.08, dCutoff: 1.0 }) {
    this.params = params;
    this.fx = new OneEuroFilter(params);
    this.fy = new OneEuroFilter(params);
    this.fz = new OneEuroFilter(params);
  }
  filter(p, tSec) {
    return {
      x: this.fx.filter(p.x, tSec),
      y: this.fy.filter(p.y, tSec),
      z: this.fz.filter(p.z || 0, tSec),
      visibility: p.visibility,
    };
  }
  setParams(params) {
    this.fx.setParams(params);
    this.fy.setParams(params);
    this.fz.setParams(params);
  }
  reset() {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }
}

export class LandmarkListSmoother {
  constructor(params = { minCutoff: 1.6, beta: 0.12, dCutoff: 1.0 }) {
    this.params = params;
    this.filters = [];
  }
  filter(landmarks, tSec) {
    if (!landmarks || landmarks.length === 0) return landmarks;
    if (this.filters.length !== landmarks.length) {
      this.filters = landmarks.map(() => new Point3DSmoother(this.params));
    }
    return landmarks.map((p, i) => this.filters[i].filter(p, tSec));
  }
  setParams(params) {
    this.params = { ...this.params, ...params };
    for (const f of this.filters) f.setParams(this.params);
  }
  reset() {
    for (const f of this.filters) f.reset();
  }
}
