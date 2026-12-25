"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Formula = require("../formula.js");

test("compile évalue les opérations et la priorité des opérateurs", () => {
  assert.equal(Formula.compile("2 + 3 * 4")({}), 14);
  assert.equal(Formula.compile("2 ^ 3 ^ 2")({}), 512);
  assert.equal(Formula.compile("(2 + 3) * 4")({}), 20);
});

test("compile utilise t, pi et les fonctions mathématiques", () => {
  const fn = Formula.compile("sin(pi / 2) + exp(-t)");
  assert.ok(Math.abs(fn({ t: 0 }) - 2) < 1e-9);
  assert.ok(Math.abs(fn({ t: 1 }) - (1 + Math.exp(-1))) < 1e-9);
  assert.equal(Formula.validate("0.2 * exp(-3*t)"), true);
});

test("compile supporte min, max, pow et les parenthèses", () => {
  assert.equal(Formula.compile("max(1, min(5, pow(2, 3)))")({}), 5);
});

test("validate rejette les variables et fonctions inconnues", () => {
  assert.throws(() => Formula.validate("unknown + 1"), /Variable inconnue/);
  assert.throws(() => Formula.validate("process()"), /Fonction inconnue/);
  assert.throws(() => Formula.validate("globalThis.process()"));
});

test("validate rejette les expressions invalides", () => {
  assert.throws(() => Formula.validate("2 +"), /Attendu|Token/);
  assert.throws(() => Formula.validate(""), /Formule vide/);
});
