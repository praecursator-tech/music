const Geometry = (() => {
  "use strict";

  const SCALE = [0, 3, 5, 7, 10];
  const STEPS_PER_BAR = 16;

  function mulberry32(seed) {
    let value = seed >>> 0;
    return function () {
      value |= 0;
      value = value + 0x6D2B79F5 | 0;
      let t = Math.imul(value ^ value >>> 15, 1 | value);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function sampleSphere(radius) {
    const points = [];
    const latitudes = 8;
    const longitudes = 16;

    for (let i = 0; i < latitudes; i++) {
      const theta = Math.PI * (i + 0.5) / latitudes;
      for (let j = 0; j < longitudes; j++) {
        const phi = 2 * Math.PI * j / longitudes;
        points.push({
          x: radius * Math.sin(theta) * Math.cos(phi),
          y: radius * Math.sin(theta) * Math.sin(phi),
          z: radius * Math.cos(theta),
          phi
        });
      }
    }

    return points;
  }

  function sampleCube(size) {
    const points = [];
    const faces = [
      { axis: "x", sign: 1 },
      { axis: "x", sign: -1 },
      { axis: "y", sign: 1 },
      { axis: "y", sign: -1 },
      { axis: "z", sign: 1 },
      { axis: "z", sign: -1 }
    ];
    const grid = 4;

    for (const face of faces) {
      for (let i = 0; i < grid; i++) {
        for (let j = 0; j < grid; j++) {
          const u = -size + 2 * size * (i + 0.5) / grid;
          const v = -size + 2 * size * (j + 0.5) / grid;
          if (face.axis === "x") points.push({ x: face.sign * size, y: u, z: v });
          else if (face.axis === "y") points.push({ x: u, y: face.sign * size, z: v });
          else points.push({ x: u, y: v, z: face.sign * size });
        }
      }
    }

    return points;
  }

  function sampleTorus(radius, tubeRadius) {
    const points = [];
    const thetaSteps = 16;
    const phiSteps = 16;

    for (let i = 0; i < thetaSteps; i++) {
      const theta = 2 * Math.PI * i / thetaSteps;
      for (let j = 0; j < phiSteps; j++) {
        const phi = 2 * Math.PI * j / phiSteps;
        points.push({
          x: (radius + tubeRadius * Math.cos(theta)) * Math.cos(phi),
          y: (radius + tubeRadius * Math.cos(theta)) * Math.sin(phi),
          z: tubeRadius * Math.sin(theta),
          phi
        });
      }
    }

    return points;
  }

  function sampleObject(object, params) {
    const values = params || {};
    if (object === "cube") return sampleCube(Number(values.a) || 1);
    if (object === "torus") {
      const radius = Number(values.R) || 2;
      const tubeRadius = Math.max(0.05, Math.min(Number(values.r) || 0.7, radius * 0.8));
      return sampleTorus(radius, tubeRadius);
    }
    return sampleSphere(Number(values.R) || 1);
  }

  function normalizePoints(points) {
    const mins = { x: Infinity, y: Infinity, z: Infinity };
    const maxs = { x: -Infinity, y: -Infinity, z: -Infinity };

    for (const point of points) {
      for (const axis of ["x", "y", "z"]) {
        mins[axis] = Math.min(mins[axis], point[axis]);
        maxs[axis] = Math.max(maxs[axis], point[axis]);
      }
    }

    const ranges = {
      x: maxs.x - mins.x || 1,
      y: maxs.y - mins.y || 1,
      z: maxs.z - mins.z || 1
    };

    let maxDistance = 0;
    for (const point of points) {
      const distance = Math.sqrt(point.x * point.x + point.y * point.y + point.z * point.z);
      maxDistance = Math.max(maxDistance, distance);
    }
    if (maxDistance === 0) maxDistance = 1;

    return points.map(point => {
      const unit = value => Math.max(0, Math.min(1, value));
      const angle = typeof point.phi === "number"
        ? point.phi / (2 * Math.PI)
        : (Math.atan2(point.y, point.x) + Math.PI) / (2 * Math.PI);

      return {
        ...point,
        nx: unit((point.x - mins.x) / ranges.x),
        ny: unit((point.y - mins.y) / ranges.y),
        nz: unit((point.z - mins.z) / ranges.z),
        distance: unit(Math.sqrt(point.x * point.x + point.y * point.y + point.z * point.z) / maxDistance),
        angle01: unit(angle)
      };
    });
  }

  function generateGeometry(object, params, mapping, seed, bars, bpm) {
    const barCount = Math.max(1, Math.min(8, Math.round(Number(bars) || 4)));
    const tempo = Math.max(40, Math.min(220, Number(bpm) || 100));
    const points = normalizePoints(sampleObject(object, params));
    const random = mulberry32(Number(seed) || 1);
    const scaleRotation = Math.floor(random() * SCALE.length);
    const totalSteps = barCount * STEPS_PER_BAR;
    const secondsPerStep = 60 / tempo / 4;

    const events = points.map((point, index) => {
      let time01;
      let pitch01;
      let pan;
      let amplitude;
      let filter;

      if (mapping === "spatial") {
        time01 = point.nz;
        pitch01 = point.nx;
        pan = point.ny * 2 - 1;
        amplitude = 0.15 + 0.25 * point.nz;
        filter = 500 + 3500 * point.nx;
      } else if (mapping === "angular") {
        time01 = point.angle01;
        pitch01 = point.nz;
        pan = point.nx * 2 - 1;
        amplitude = 0.15 + 0.25 * point.distance;
        filter = 500 + 3500 * point.distance;
      } else {
        time01 = point.angle01;
        pitch01 = point.nz;
        pan = 0;
        amplitude = 0.1 + 0.4 * point.distance;
        filter = 300 + 5000 * point.distance;
      }

      const step = Math.max(0, Math.min(totalSteps - 1, Math.floor(time01 * totalSteps)));
      const noteIndex = Math.floor(pitch01 * 10) + scaleRotation;
      const midi = 48 + SCALE[noteIndex % SCALE.length] + 12 * Math.floor(noteIndex / SCALE.length);

      return {
        pointIndex: index,
        step,
        time: step * secondsPerStep,
        duration: secondsPerStep * 0.9,
        midi,
        pan: Math.max(-1, Math.min(1, pan)),
        amplitude,
        filter
      };
    });

    events.sort((a, b) => a.time - b.time || a.midi - b.midi);

    return {
      points,
      events,
      duration: barCount * 4 * 60 / tempo,
      totalSteps,
      secondsPerStep,
      bars: barCount,
      bpm: tempo
    };
  }

  return { SCALE, sampleObject, normalizePoints, generateGeometry };
})();

if (typeof globalThis !== "undefined") globalThis.Geometry = Geometry;
if (typeof module !== "undefined" && module.exports) module.exports = Geometry;
