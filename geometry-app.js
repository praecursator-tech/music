"use strict";

const GEOMETRY_STORAGE_KEY = "geometry_projects_v1";
let currentGeometry = null;
let geometryEventMap = new Map();
let geometryViewSize = 1;
let geometryPlayback = null;
let geometryRAF = null;

function $(id) {
  return document.getElementById(id);
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function formatDuration(seconds) {
  const value = Math.max(0, Math.round(seconds));
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}

function setGeometryStatus(text, type) {
  const element = $("geometry-status");
  element.textContent = text || "";
  element.className = "message" + (type ? " " + type : "");
}

function loadGeometryProjects() {
  try {
    const raw = JSON.parse(localStorage.getItem(GEOMETRY_STORAGE_KEY));
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function saveGeometryProjects(projects) {
  localStorage.setItem(GEOMETRY_STORAGE_KEY, JSON.stringify(projects));
}

function upsertGeometryProject(project) {
  const projects = loadGeometryProjects();
  const index = projects.findIndex(item => item.id === project.id);
  const now = new Date().toISOString();

  if (index >= 0) {
    project.createdAt = projects[index].createdAt || now;
    project.updatedAt = now;
    projects[index] = project;
  } else {
    project.createdAt = now;
    project.updatedAt = now;
    projects.unshift(project);
  }

  saveGeometryProjects(projects);
  return project;
}

function deleteGeometryProject(id) {
  saveGeometryProjects(loadGeometryProjects().filter(project => project.id !== id));
}

function renderGeometryParams(params) {
  const object = $("geometry-object").value;
  const container = $("geometry-params");
  container.innerHTML = "";
  let fields;

  if (object === "torus") {
    fields = [
      { key: "R", label: "Grand rayon R", value: params && params.R !== undefined ? params.R : 2 },
      { key: "r", label: "Rayon du tube r", value: params && params.r !== undefined ? params.r : 0.7 }
    ];
  } else if (object === "cube") {
    fields = [
      { key: "a", label: "Demi-côté a", value: params && params.a !== undefined ? params.a : 1 }
    ];
  } else {
    fields = [
      { key: "R", label: "Rayon R", value: params && params.R !== undefined ? params.R : 1 }
    ];
  }

  for (const field of fields) {
    const wrapper = document.createElement("div");
    const label = document.createElement("label");
    label.textContent = field.label;
    label.htmlFor = `geometry-param-${field.key}`;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0.05";
    input.step = "0.1";
    input.value = field.value;
    input.dataset.param = field.key;
    input.id = `geometry-param-${field.key}`;
    wrapper.appendChild(label);
    wrapper.appendChild(input);
    container.appendChild(wrapper);
  }
}

function collectGeometrySettings() {
  const params = {};
  document.querySelectorAll("#geometry-params input[data-param]").forEach(input => {
    params[input.dataset.param] = Number(input.value);
  });

  return {
    title: $("geometry-title").value.trim() || "Géométrie",
    object: $("geometry-object").value,
    mapping: $("geometry-mapping").value,
    seed: Number($("geometry-seed").value) || 1,
    bpm: Number($("geometry-bpm").value) || 100,
    params
  };
}

function computeViewSize(points) {
  let size = 1;
  for (const point of points) {
    size = Math.max(size, Math.abs(point.x), Math.abs(point.y), Math.abs(point.z));
  }
  return size;
}

function populateGeometryControls(project) {
  $("geometry-title").value = project.title;
  $("geometry-object").value = project.object;
  $("geometry-mapping").value = project.mapping;
  $("geometry-seed").value = project.seed;
  $("geometry-bpm").value = project.bpm;
  renderGeometryParams(project.params);
}

function setCurrentGeometry(project) {
  currentGeometry = deepClone(project);
  geometryEventMap = new Map(currentGeometry.events.map(event => [event.pointIndex, event]));
  geometryViewSize = computeViewSize(currentGeometry.points);
  populateGeometryControls(currentGeometry);
  drawGeometry(0);
  $("geometry-time").textContent = `0:00 / ${formatDuration(currentGeometry.duration)}`;
}

function generateGeometryProject() {
  stopGeometryPlayback();
  const settings = collectGeometrySettings();
  const result = Geometry.generateGeometry(
    settings.object,
    settings.params,
    settings.mapping,
    settings.seed,
    4,
    settings.bpm
  );

  currentGeometry = {
    id: currentGeometry ? currentGeometry.id : newId(),
    title: settings.title,
    object: settings.object,
    params: settings.params,
    mapping: settings.mapping,
    seed: settings.seed,
    bpm: settings.bpm,
    bars: 4,
    events: result.events,
    points: result.points,
    duration: result.duration,
    secondsPerStep: result.secondsPerStep
  };

  geometryEventMap = new Map(currentGeometry.events.map(event => [event.pointIndex, event]));
  geometryViewSize = computeViewSize(currentGeometry.points);
  setGeometryStatus("Géométrie générée ✔", "ok");
  drawGeometry(0);
  $("geometry-time").textContent = `0:00 / ${formatDuration(currentGeometry.duration)}`;
}

function scheduleGeometryEvents(ctx, events, destination, startTime) {
  for (const event of events) {
    const when = startTime + event.time;
    const oscillator = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();

    oscillator.type = "sine";
    oscillator.frequency.value = MusicAudio.midiToFreq(event.midi);
    filter.type = "lowpass";
    filter.frequency.value = event.filter;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(event.amplitude, when + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + event.duration);
    panner.pan.value = event.pan;

    oscillator.connect(filter).connect(gain).connect(panner).connect(destination);
    oscillator.start(when);
    oscillator.stop(when + event.duration + 0.02);
  }
}

async function playGeometry() {
  if (!currentGeometry) return;
  if (geometryPlayback) {
    stopGeometryPlayback();
    return;
  }

  try {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) throw new Error("La lecture audio n’est pas disponible dans ce navigateur.");

    const ctx = new AudioContextClass();
    await ctx.resume();
    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    const startTime = ctx.currentTime + 0.08;
    scheduleGeometryEvents(ctx, currentGeometry.events, master, startTime);

    geometryPlayback = {
      context: ctx,
      startTime,
      duration: currentGeometry.duration,
      stop: () => ctx.close()
    };

    $("btn-geometry-play").classList.add("hidden");
    $("btn-geometry-stop").classList.remove("hidden");
    setGeometryStatus("Lecture…");

    const tick = () => {
      if (!geometryPlayback) return;
      const elapsed = Math.max(0, ctx.currentTime - startTime);
      const time = Math.min(elapsed, currentGeometry.duration);
      drawGeometry(time);
      $("geometry-time").textContent = `${formatDuration(time)} / ${formatDuration(currentGeometry.duration)}`;

      if (elapsed >= currentGeometry.duration) {
        stopGeometryPlayback();
        drawGeometry(currentGeometry.duration);
        setGeometryStatus("Lecture terminée ✔", "ok");
        return;
      }

      geometryRAF = requestAnimationFrame(tick);
    };

    geometryRAF = requestAnimationFrame(tick);
  } catch (error) {
    setGeometryStatus(error.message || "Impossible de lancer la lecture.", "error");
  }
}

function stopGeometryPlayback() {
  if (geometryRAF !== null) {
    cancelAnimationFrame(geometryRAF);
    geometryRAF = null;
  }

  if (geometryPlayback) {
    try { geometryPlayback.stop(); } catch (e) {}
    geometryPlayback = null;
  }

  const play = $("btn-geometry-play");
  const stop = $("btn-geometry-stop");
  if (play && stop) {
    play.classList.remove("hidden");
    stop.classList.add("hidden");
  }
}

function drawGeometry(time) {
  const canvas = $("geometry-canvas");
  if (!canvas || !currentGeometry) return;

  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);

  const points = currentGeometry.points;
  const scale = Math.min(width, height) / (4 * geometryViewSize);
  const angle = time * 0.6;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const secondsPerStep = 60 / currentGeometry.bpm / 4;
  const currentStep = Math.floor(time / secondsPerStep);

  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const rotatedX = point.x * cosine - point.z * sine;
    const rotatedZ = point.x * sine + point.z * cosine;
    const perspective = 1 / (1 + rotatedZ / (4 * geometryViewSize));
    const x = width / 2 + rotatedX * scale * perspective;
    const y = height / 2 - point.y * scale * perspective;
    const event = geometryEventMap.get(index);
    const active = event && event.step === currentStep;
    const hue = event ? (200 + (event.midi - 48) * 12) % 360 : 200;

    ctx.fillStyle = active ? "#fff" : `hsl(${hue}, 80%, 60%)`;
    const size = active ? 6 : 3;
    ctx.fillRect(x - size / 2, y - size / 2, size, size);
  }
}

function downloadGeometryBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportGeometryWav() {
  if (!currentGeometry) return;

  stopGeometryPlayback();
  const button = $("btn-geometry-export");
  button.disabled = true;
  setGeometryStatus("Rendu audio en cours…");

  try {
    const OfflineContextClass = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!OfflineContextClass) throw new Error("L’export WAV n’est pas disponible dans ce navigateur.");

    const sampleRate = 44100;
    const length = Math.max(1, Math.ceil(currentGeometry.duration * sampleRate));
    const ctx = new OfflineContextClass(2, length, sampleRate);
    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    scheduleGeometryEvents(ctx, currentGeometry.events, master, 0);
    const buffer = await ctx.startRendering();
    const blob = MusicAudio.encodeWav(buffer);
    const filename = (currentGeometry.title || "geometrie")
      .replace(/[^\w\-À-ÿ ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") + ".wav";
    downloadGeometryBlob(blob, filename);
    setGeometryStatus(`WAV exporté ✔ (${(blob.size / 1048576).toFixed(1)} Mo)`, "ok");
  } catch (error) {
    setGeometryStatus(error.message || "Échec de l’export WAV.", "error");
  } finally {
    button.disabled = false;
  }
}

function saveGeometryProject() {
  if (!currentGeometry) generateGeometryProject();
  if (!currentGeometry) return;

  currentGeometry.title = $("geometry-title").value.trim() || "Géométrie";
  upsertGeometryProject(deepClone(currentGeometry));
  setGeometryStatus("Géométrie sauvegardée ✔", "ok");
  renderGeometryLibrary();
}

function renderGeometryLibrary() {
  const list = $("library-list");
  const projects = loadGeometryProjects();
  list.innerHTML = "";
  $("library-empty").classList.toggle("hidden", projects.length > 0);

  for (const project of projects) {
    const item = document.createElement("li");

    const name = document.createElement("div");
    name.className = "song-name";
    name.textContent = project.title || "Sans titre";
    item.appendChild(name);

    const meta = document.createElement("div");
    meta.className = "song-meta";
    const date = project.updatedAt ? new Date(project.updatedAt).toLocaleDateString("fr-FR") : "";
    meta.textContent = `${project.object} · ${project.mapping} · ${project.bpm} BPM${date ? " · " + date : ""}`;
    item.appendChild(meta);

    const actions = document.createElement("div");
    actions.className = "song-actions";

    const load = document.createElement("button");
    load.textContent = "✎ Charger";
    load.addEventListener("click", () => {
      setCurrentGeometry(project);
      setGeometryStatus("Géométrie chargée ✔", "ok");
    });
    actions.appendChild(load);

    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "Supprimer";
    remove.addEventListener("click", () => {
      if (confirm(`Supprimer « ${project.title || "Sans titre"} » ?`)) {
        deleteGeometryProject(project.id);
        renderGeometryLibrary();
      }
    });
    actions.appendChild(remove);

    item.appendChild(actions);
    list.appendChild(item);
  }
}

function bindGeometryEvents() {
  $("btn-geometry-generate").addEventListener("click", generateGeometryProject);
  $("btn-geometry-play").addEventListener("click", playGeometry);
  $("btn-geometry-stop").addEventListener("click", () => {
    stopGeometryPlayback();
    drawGeometry(0);
    setGeometryStatus("Lecture arrêtée.");
  });
  $("btn-geometry-save").addEventListener("click", saveGeometryProject);
  $("btn-geometry-export").addEventListener("click", exportGeometryWav);
  $("geometry-object").addEventListener("change", () => renderGeometryParams());
}

bindGeometryEvents();
renderGeometryParams();
renderGeometryLibrary();
generateGeometryProject();
