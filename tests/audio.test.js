"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const MusicAudio = require("../audio.js");

function makeProject() {
  return {
    bpm: 120,
    bars: 2,
    patterns: {
      kick: Array(32).fill(false),
      snare: Array(32).fill(false),
      hihat: Array(32).fill(false),
      bass: Array(32).fill(false),
      lead: Array(32).fill(false),
      formula: Array(32).fill(false)
    },
    notes: { bass: 36, lead: 60 },
    formulas: { frequency: "220", amplitude: "0.2", filter: "2000" },
    lyrics: ""
  };
}

test("midiToFreq convertit les notes MIDI en fréquence", () => {
  assert.equal(MusicAudio.midiToFreq(69), 440);
  assert.equal(MusicAudio.midiToFreq(81), 880);
  assert.ok(Math.abs(MusicAudio.midiToFreq(60) - 261.6255653) < 0.0001);
});

test("getTotalDuration calcule la durée d’une instrumental", () => {
  const project = makeProject();
  assert.equal(MusicAudio.getTotalSteps(project), 32);
  assert.equal(MusicAudio.getSecondsPerStep(project), 0.125);
  assert.equal(MusicAudio.getTotalDuration(project), 4);
});

test("buildEvents place les pas actifs dans le temps", () => {
  const project = makeProject();
  project.patterns.kick[0] = true;
  project.patterns.kick[16] = true;
  project.patterns.bass[0] = true;

  const events = MusicAudio.buildEvents(project);
  assert.equal(events.length, 3);
  assert.deepEqual(events.map(event => event.track), ["kick", "bass", "kick"]);
  assert.equal(events[1].note, 36);
  assert.equal(events[2].time, 2);
});

test("buildEvents ignore les pas inactifs et les mesures hors limites", () => {
  const project = makeProject();
  project.bars = 1;
  project.patterns.lead[16] = true;
  project.patterns.lead[3] = true;

  const events = MusicAudio.buildEvents(project);
  assert.equal(events.length, 1);
  assert.equal(events[0].track, "lead");
  assert.equal(events[0].step, 3);
});

test("buildStepEvents retourne les événements d’un pas pour la lecture live", () => {
  const project = makeProject();
  project.patterns.kick[3] = true;
  project.patterns.bass[3] = true;
  project.notes.bass = 40;

  const events = MusicAudio.buildStepEvents(project, 3);
  assert.deepEqual(events.map(event => event.track), ["kick", "bass"]);
  assert.equal(events[0].time, 0);
  assert.equal(events[1].note, 40);
  assert.deepEqual(MusicAudio.buildStepEvents(project, 4), []);
  assert.deepEqual(MusicAudio.buildStepEvents(project, 32), []);
});

test("buildStepEvents crée un événement Formule avec ses formules", () => {
  const project = makeProject();
  project.patterns.formula[2] = true;
  project.formulas.frequency = "330 * sin(t)";

  const events = MusicAudio.buildStepEvents(project, 2);
  assert.equal(events.length, 1);
  assert.equal(events[0].track, "formula");
  assert.equal(events[0].formulas.frequency, "330 * sin(t)");
  assert.ok(events[0].duration > 0);
});

test("getPlaybackRange limite la lecture entre deux mesures", () => {
  const project = makeProject();
  project.bars = 8;
  project.rangeStart = 2;
  project.rangeEnd = 4;

  const range = MusicAudio.getPlaybackRange(project);
  assert.equal(range.startBar, 2);
  assert.equal(range.endBar, 4);
  assert.equal(range.firstStep, 32);
  assert.equal(range.lastStep, 79);
});

test("getTotalSteps accepte jusqu’à 128 mesures", () => {
  const project = makeProject();
  project.bars = 128;

  assert.equal(MusicAudio.getTotalSteps(project), 2048);
  const range = MusicAudio.getPlaybackRange(project);
  assert.equal(range.startBar, 0);
  assert.equal(range.endBar, 127);
});

test("encodeWav produit un en-tête WAV 16 bits valide", async () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1]);
  const buffer = {
    numberOfChannels: 1,
    sampleRate: 8000,
    length: samples.length,
    getChannelData: () => samples
  };

  const blob = MusicAudio.encodeWav(buffer);
  assert.equal(blob.type, "audio/wav");

  const data = await blob.arrayBuffer();
  const view = new DataView(data);
  const bytes = new Uint8Array(data);

  assert.equal(view.byteLength, 44 + 8);
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "RIFF");
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), "WAVE");
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 8000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 8);
});
