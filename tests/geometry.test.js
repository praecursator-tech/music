"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Geometry = require("../geometry.js");

test("sampleObject produit les points des trois objets", () => {
  assert.equal(Geometry.sampleObject("sphere", { R: 1 }).length, 128);
  assert.equal(Geometry.sampleObject("cube", { a: 1 }).length, 96);
  assert.equal(Geometry.sampleObject("torus", { R: 2, r: 0.7 }).length, 256);
});

test("generateGeometry est déterministe pour une même graine", () => {
  const first = Geometry.generateGeometry("sphere", { R: 1 }, "spatial", 42, 4, 100);
  const second = Geometry.generateGeometry("sphere", { R: 1 }, "spatial", 42, 4, 100);

  assert.deepEqual(first.events, second.events);
  assert.equal(first.duration, 9.6);
});

test("les mappings produisent des événements audio valides", () => {
  for (const object of ["sphere", "cube", "torus"]) {
    for (const mapping of ["spatial", "angular", "radial"]) {
      const result = Geometry.generateGeometry(object, { R: 2, r: 0.7, a: 1 }, mapping, 7, 4, 100);
      assert.equal(result.events.length, result.points.length);

      for (const event of result.events) {
        assert.ok(event.time >= 0);
        assert.ok(event.step >= 0 && event.step < result.totalSteps);
        assert.ok(event.midi > 0 && event.midi <= 127);
        assert.ok(event.pan >= -1 && event.pan <= 1);
        assert.ok(event.amplitude > 0);
        assert.ok(event.filter > 0);
      }
    }
  }
});

test("normalizePoints normalise les coordonnées et les angles", () => {
  const points = Geometry.normalizePoints(Geometry.sampleObject("torus", { R: 2, r: 0.7 }));

  for (const point of points) {
    for (const key of ["nx", "ny", "nz", "distance", "angle01"]) {
      assert.ok(point[key] >= 0 && point[key] <= 1);
    }
  }
});
