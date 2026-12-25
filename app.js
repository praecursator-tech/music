"use strict";

const STORAGE_KEY = "music_projects_v1";
const TRACKS = [
  { id: "kick", label: "Kick" },
  { id: "snare", label: "Snare" },
  { id: "hihat", label: "Hi-hat" },
  { id: "bass", label: "Basse", tonal: true },
  { id: "lead", label: "Lead", tonal: true },
  { id: "formula", label: "Formule" }
];
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_OPTIONS = [];

for (let octave = 1; octave <= 5; octave++) {
  for (let i = 0; i < NOTE_NAMES.length; i++) {
    NOTE_OPTIONS.push({
      value: (octave + 1) * 12 + i,
      label: `${NOTE_NAMES[i]}${octave}`
    });
  }
}

let currentProject = null;
let editorOrigin = "home";
let playerProject = null;
let playerOrigin = "home";
let playback = null;
let playerRAF = null;
let playbackRequest = 0;
let editorBar = 0;
let playerBar = 0;
let copiedBar = null;
let formulaPreview = null;
let formulaPreviewTimer = null;
let formulaPreviewRequest = 0;

function $(id) {
  return document.getElementById(id);
}

function clamp(value, min, max, fallback) {
  if (value === "" || value === null || value === undefined) return fallback;
  const number = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(number) ? number : fallback));
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function formatDuration(seconds) {
  const value = Math.max(0, Math.round(seconds));
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}

function normalizeProject(project) {
  const bars = Math.round(clamp(project.bars || 4, 1, 128, 4));
  const totalSteps = bars * MusicAudio.STEPS_PER_BAR;
  const patterns = {};

  for (const track of TRACKS) {
    const source = project.patterns && Array.isArray(project.patterns[track.id])
      ? project.patterns[track.id]
      : [];
    patterns[track.id] = Array.from({ length: totalSteps }, (_, index) => Boolean(source[index]));
  }

  const rangeStart = Math.round(clamp(project.rangeStart || 0, 0, bars - 1, 0));
  const rangeEnd = Math.round(clamp(
    project.rangeEnd === undefined ? bars - 1 : project.rangeEnd,
    rangeStart,
    bars - 1,
    bars - 1
  ));

  return {
    ...project,
    bpm: Math.round(clamp(project.bpm || 90, 40, 220, 90)),
    bars,
    patterns,
    notes: {
      bass: Number(project.notes && project.notes.bass) || 36,
      lead: Number(project.notes && project.notes.lead) || 60
    },
    formulas: {
      frequency: String((project.formulas && project.formulas.frequency) || "220"),
      amplitude: String((project.formulas && project.formulas.amplitude) || "0.2 * exp(-3*t)"),
      filter: String((project.formulas && project.formulas.filter) || "2000")
    },
    lyrics: String(project.lyrics || ""),
    rangeStart,
    rangeEnd
  };
}

function loadProjects() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(raw) ? raw.map(normalizeProject) : [];
  } catch (e) {
    return [];
  }
}

function saveProjects(projects) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
}

function upsertProject(project) {
  const projects = loadProjects();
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

  saveProjects(projects);
  return project;
}

function deleteProject(id) {
  saveProjects(loadProjects().filter(project => project.id !== id));
}

function defaultProject() {
  const bars = 4;
  const totalSteps = bars * MusicAudio.STEPS_PER_BAR;
  const patterns = {};

  for (const track of TRACKS) {
    patterns[track.id] = Array(totalSteps).fill(false);
  }

  for (let bar = 0; bar < bars; bar++) {
    const offset = bar * MusicAudio.STEPS_PER_BAR;
    patterns.kick[offset] = true;
    patterns.kick[offset + 8] = true;
    patterns.snare[offset + 4] = true;
    patterns.snare[offset + 12] = true;
    patterns.bass[offset] = true;
    patterns.bass[offset + 8] = true;

    for (let step = 0; step < MusicAudio.STEPS_PER_BAR; step += 2) {
      patterns.hihat[offset + step] = true;
    }
  }

  return normalizeProject({
    id: newId(),
    title: "Nouvelle instrumental",
    bpm: 90,
    bars,
    patterns,
    notes: { bass: 36, lead: 60 },
    lyrics: ""
  });
}

function resizeProject(project, bars) {
  const resized = deepClone(project);
  resized.bars = bars;
  const totalSteps = bars * MusicAudio.STEPS_PER_BAR;

  for (const track of TRACKS) {
    const source = resized.patterns[track.id] || [];
    resized.patterns[track.id] = Array.from(
      { length: totalSteps },
      (_, index) => Boolean(source[index])
    );
  }

  return normalizeProject(resized);
}

function showScreen(id) {
  if (id !== "screen-player") stopPlayback();
  document.querySelectorAll(".screen").forEach(screen => {
    screen.classList.toggle("hidden", screen.id !== id);
  });
}

function setEditorMessage(text, type) {
  const element = $("editor-msg");
  element.textContent = text || "";
  element.className = "message" + (type ? " " + type : "");
}

function setPlayerMessage(text, type) {
  const element = $("player-status");
  element.textContent = text || "";
  element.className = "message" + (type ? " " + type : "");
}

function collectEditor() {
  if (!currentProject) return;
  currentProject.title = $("project-title").value.trim();
  currentProject.bpm = Math.round(clamp($("project-bpm").value, 40, 220, 90));
  currentProject.bars = Math.round(clamp($("project-bars").value, 1, 128, currentProject.bars));
  currentProject.lyrics = $("project-lyrics").value;
}

function validateEditor(requireTitle) {
  collectEditor();

  const formulaError = formulasError(currentProject);
  if (formulaError) {
    alert(`Formule invalide : ${formulaError}`);
    return false;
  }

  if (requireTitle && !currentProject.title) {
    alert("Donne un titre à ton instrumental avant de l’enregistrer.");
    return false;
  }

  const hasSteps = TRACKS.some(track => currentProject.patterns[track.id].some(Boolean));
  if (!hasSteps) {
    alert("Active au moins un pas sur la grille avant de continuer.");
    return false;
  }

  return true;
}

function populateBarSelect(select, bars, selected) {
  select.innerHTML = "";
  for (let bar = 0; bar < bars; bar++) {
    const option = document.createElement("option");
    option.value = bar;
    option.textContent = `Mesure ${bar + 1}`;
    select.appendChild(option);
  }
  select.value = selected;
}

function copyBar(project, barIndex) {
  const patterns = {};
  for (const track of TRACKS) {
    const source = project.patterns[track.id];
    patterns[track.id] = Array.from(
      { length: MusicAudio.STEPS_PER_BAR },
      (_, step) => Boolean(source[barIndex * MusicAudio.STEPS_PER_BAR + step])
    );
  }
  return { patterns };
}

function pasteBar(project, barIndex) {
  if (!copiedBar) return false;
  for (const track of TRACKS) {
    project.patterns[track.id].splice(
      barIndex * MusicAudio.STEPS_PER_BAR,
      MusicAudio.STEPS_PER_BAR,
      ...copiedBar.patterns[track.id]
    );
  }
  return true;
}

function applyBarToAll(project, barIndex) {
  const source = copyBar(project, barIndex).patterns;
  for (const track of TRACKS) {
    for (let bar = 0; bar < project.bars; bar++) {
      project.patterns[track.id].splice(
        bar * MusicAudio.STEPS_PER_BAR,
        MusicAudio.STEPS_PER_BAR,
        ...source[track.id]
      );
    }
  }
}

function renderFormulaFields(wrapper, project, onChange) {
  wrapper.innerHTML = "";
  const fields = [
    { key: "frequency", label: "Fréquence f(t) (Hz)" },
    { key: "amplitude", label: "Amplitude A(t) (0 à 1)" },
    { key: "filter", label: "Filtre Fc(t) (Hz)" }
  ];

  for (const field of fields) {
    const label = document.createElement("label");
    label.textContent = field.label;
    const input = document.createElement("input");
    input.type = "text";
    input.value = project.formulas[field.key];
    input.addEventListener("input", () => {
      project.formulas[field.key] = input.value;
      if (onChange) onChange();
    });
    wrapper.appendChild(label);
    wrapper.appendChild(input);
  }

  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "Variable : t (secondes). Fonctions : sin, cos, tan, exp, log, sqrt, abs, pow, min, max. Constantes : pi, e.";
  wrapper.appendChild(hint);
}

function formulasError(project) {
  try {
    Formula.validate(project.formulas.frequency);
    Formula.validate(project.formulas.amplitude);
    Formula.validate(project.formulas.filter);
    return null;
  } catch (e) {
    return e.message;
  }
}

function makeNoteSelect(track, project, onChange) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Note de ${track.label}`);

  for (const option of NOTE_OPTIONS) {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label;
    select.appendChild(element);
  }

  select.value = project.notes[track.id];
  select.addEventListener("change", () => {
    project.notes[track.id] = Number(select.value);
    if (onChange) onChange();
  });
  return select;
}

function renderTrackGridInto(wrapper, project, barIndex, onChange) {
  const selectedBar = Math.max(0, Math.min(project.bars - 1, barIndex));
  wrapper.innerHTML = "";

  for (const track of TRACKS) {
    const row = document.createElement("div");
    row.className = "track-row";

    const label = document.createElement("div");
    label.className = "track-label";
    label.textContent = track.label;
    if (track.tonal) label.appendChild(makeNoteSelect(track, project, onChange));
    row.appendChild(label);

    const barsWrapper = document.createElement("div");
    barsWrapper.className = "bars-wrap";
    const group = document.createElement("div");
    group.className = "bar-group";

    const barLabel = document.createElement("div");
    barLabel.className = "bar-label";
    barLabel.textContent = `Mesure ${selectedBar + 1}`;
    group.appendChild(barLabel);

    const steps = document.createElement("div");
    steps.className = "bar-steps";

    for (let step = 0; step < MusicAudio.STEPS_PER_BAR; step++) {
      const index = selectedBar * MusicAudio.STEPS_PER_BAR + step;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "step" + (project.patterns[track.id][index] ? " active" : "");
      button.textContent = step + 1;
      button.title = `${track.label} — mesure ${selectedBar + 1}, pas ${step + 1}`;
      button.addEventListener("click", () => {
        project.patterns[track.id][index] = !project.patterns[track.id][index];
        button.classList.toggle("active");
        if (onChange) onChange(track, index);
      });
      steps.appendChild(button);
    }

    group.appendChild(steps);
    barsWrapper.appendChild(group);
    row.appendChild(barsWrapper);
    wrapper.appendChild(row);
  }
}

function renderTrackGrid() {
  editorBar = Math.max(0, Math.min(currentProject.bars - 1, editorBar));
  renderTrackGridInto($("track-grid"), currentProject, editorBar, () => setEditorMessage(""));
}

function renderLiveGrid() {
  playerBar = Math.max(0, Math.min(playerProject.bars - 1, playerBar));
  renderTrackGridInto($("live-track-grid"), playerProject, playerBar, () => {
    if (playback) setPlayerMessage("Modification en direct…");
  });
}

function getRangeStartTime() {
  if (!playerProject) return 0;
  return (playerProject.rangeStart || 0) * 60 / playerProject.bpm * 4;
}

function getRangeEndTime() {
  if (!playerProject) return 0;
  const end = playerProject.rangeEnd === undefined ? playerProject.bars - 1 : playerProject.rangeEnd;
  return (end + 1) * 60 / playerProject.bpm * 4;
}

function collectPlayerRange() {
  if (!playerProject) return;
  const max = playerProject.bars;
  const start = Math.round(clamp($("range-start").value, 1, max, 1)) - 1;
  let end = Math.round(clamp($("range-end").value, 1, max, max)) - 1;
  if (end < start) end = start;

  playerProject.rangeStart = start;
  playerProject.rangeEnd = end;
  $("range-start").max = max;
  $("range-end").max = max;
  $("range-start").value = start + 1;
  $("range-end").value = end + 1;
}

function onPlayerRangeChange() {
  collectPlayerRange();
  playerBar = playerProject.rangeStart;
  populateBarSelect($("player-bar"), playerProject.bars, playerBar);
  renderLiveGrid();

  if (playback) {
    stopPlayback();
    startPlayer();
  } else {
    updatePlayerTime(getRangeStartTime());
  }
}

function openEditor(project, origin) {
  currentProject = project ? normalizeProject(deepClone(project)) : defaultProject();
  editorOrigin = origin || "home";
  editorBar = 0;
  $("editor-heading").textContent = project ? "Modifier l’instrumentale" : "Nouvelle instrumental";
  $("project-title").value = currentProject.title;
  $("project-bpm").value = currentProject.bpm;
  $("project-bars").value = currentProject.bars;
  $("project-lyrics").value = currentProject.lyrics;
  populateBarSelect($("editor-bar"), currentProject.bars, editorBar);
  setEditorMessage("");
  renderFormulaFields($("formula-fields"), currentProject, () => setEditorMessage(""));
  renderTrackGrid();
  showScreen("screen-editor");
}

function renderLibrary() {
  const list = $("library-list");
  const projects = loadProjects();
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
    meta.textContent = `${project.bpm} BPM · ${project.bars} mesure(s)${date ? " · modifié le " + date : ""}`;
    item.appendChild(meta);

    const actions = document.createElement("div");
    actions.className = "song-actions";

    const edit = document.createElement("button");
    edit.textContent = "✎ Modifier";
    edit.addEventListener("click", () => openEditor(project, "library"));
    actions.appendChild(edit);

    const play = document.createElement("button");
    play.textContent = "▶ Écouter";
    play.addEventListener("click", () => openPlayer(project, "library"));
    actions.appendChild(play);

    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "Supprimer";
    remove.addEventListener("click", () => {
      if (confirm(`Supprimer « ${project.title || "Sans titre"} » ?`)) {
        deleteProject(project.id);
        renderLibrary();
      }
    });
    actions.appendChild(remove);

    item.appendChild(actions);
    list.appendChild(item);
  }
}

function stopFormulaPreview() {
  formulaPreviewRequest++;

  if (formulaPreviewTimer !== null) {
    clearTimeout(formulaPreviewTimer);
    formulaPreviewTimer = null;
  }

  if (formulaPreview) {
    try { formulaPreview.stop(); } catch (e) {}
    formulaPreview = null;
  }
}

async function testFormula() {
  if (!playerProject) return;

  const formulaError = formulasError(playerProject);
  if (formulaError) {
    setPlayerMessage(`Formule invalide : ${formulaError}`, "error");
    return;
  }

  stopFormulaPreview();
  const request = formulaPreviewRequest;

  try {
    const controller = await MusicAudio.previewFormula(playerProject, { duration: 1.5 });
    if (request !== formulaPreviewRequest) {
      controller.stop();
      return;
    }

    formulaPreview = controller;
    setPlayerMessage("Aperçu de la formule…");
    formulaPreviewTimer = setTimeout(() => {
      stopFormulaPreview();
      setPlayerMessage("Aperçu terminé ✔", "ok");
    }, 1600);
  } catch (error) {
    setPlayerMessage(error.message || "Impossible de tester la formule.", "error");
  }
}

function stopPlayback() {
  stopFormulaPreview();
  playbackRequest++;

  if (playerRAF !== null) {
    cancelAnimationFrame(playerRAF);
    playerRAF = null;
  }

  if (playback) {
    try { playback.stop(); } catch (e) {}
    playback = null;
  }

  const play = $("btn-play");
  const stop = $("btn-stop");
  if (play && stop) {
    play.classList.remove("hidden");
    stop.classList.add("hidden");
  }
}

function drawVisualizer(time) {
  const canvas = $("visualizer-canvas");
  if (!canvas || !playerProject) return;

  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);

  const secondsPerBar = 60 / playerProject.bpm * 4;
  const bar = Math.min(playerProject.bars - 1, Math.floor(time / secondsPerBar));
  const stepDuration = MusicAudio.getSecondsPerStep(playerProject);
  const currentStep = Math.floor((time % secondsPerBar) / stepDuration);
  const timelineHeight = 124;
  const left = 34;
  const right = 12;
  const top = 8;
  const stepWidth = (width - left - right) / MusicAudio.STEPS_PER_BAR;

  ctx.font = "10px system-ui";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  TRACKS.forEach((track, trackIndex) => {
    const y = top + trackIndex * 19;
    ctx.fillStyle = "#888";
    ctx.fillText(track.label, 2, y + 6);

    const activeColor = track.id === "formula" ? "#f59e0b" : "#2b6cb0";
    const inactiveColor = track.id === "formula" ? "#332200" : "#222";

    for (let step = 0; step < MusicAudio.STEPS_PER_BAR; step++) {
      const x = left + step * stepWidth;
      const active = playerProject.patterns[track.id][bar * MusicAudio.STEPS_PER_BAR + step];
      ctx.fillStyle = active ? activeColor : inactiveColor;
      ctx.fillRect(x, y, stepWidth - 2, 12);

      if (step === currentStep) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, stepWidth - 2, 12);
      }
    }
  });

  const playheadX = left + ((time % secondsPerBar) / secondsPerBar) * (width - left - right);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(playheadX, 0);
  ctx.lineTo(playheadX, timelineHeight);
  ctx.stroke();

  const frequencyTop = timelineHeight + 12;
  if (playback && playback.analyser) {
    const data = new Uint8Array(playback.analyser.frequencyBinCount);
    playback.analyser.getByteFrequencyData(data);
    const bars = 64;
    const barWidth = width / bars;

    for (let i = 0; i < bars; i++) {
      const value = data[Math.floor(i * data.length / bars)] / 255;
      const barHeight = value * (height - frequencyTop - 8);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(i * barWidth, height - barHeight, Math.max(1, barWidth - 1), barHeight);
    }
  } else {
    ctx.fillStyle = "#555";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Lance la lecture pour voir les fréquences", width / 2, frequencyTop + 30);
    ctx.textAlign = "left";
  }
}

function drawOverview(time) {
  const canvas = $("overview-canvas");
  if (!canvas || !playerProject) return;

  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);

  const total = MusicAudio.getTotalDuration(playerProject);
  const bars = playerProject.bars;
  const left = 34;
  const right = 12;
  const top = 8;
  const rowHeight = 20;
  const barWidth = (width - left - right) / bars;

  ctx.font = "10px system-ui";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  TRACKS.forEach((track, trackIndex) => {
    const y = top + trackIndex * rowHeight;
    ctx.fillStyle = "#888";
    ctx.fillText(track.label, 2, y + 6);

    for (let bar = 0; bar < bars; bar++) {
      let active = 0;
      const offset = bar * MusicAudio.STEPS_PER_BAR;
      for (let step = 0; step < MusicAudio.STEPS_PER_BAR; step++) {
        if (playerProject.patterns[track.id][offset + step]) active++;
      }

      const intensity = active / MusicAudio.STEPS_PER_BAR;
      const activeColor = track.id === "formula"
        ? `rgba(245,158,11,${0.25 + 0.75 * intensity})`
        : `rgba(43,108,176,${0.25 + 0.75 * intensity})`;
      const inactiveColor = track.id === "formula" ? "#2a1a00" : "#222";
      ctx.fillStyle = active ? activeColor : inactiveColor;
      ctx.fillRect(left + bar * barWidth, y, Math.max(1, barWidth - 1), 12);
    }
  });

  const playheadX = left + Math.min(1, Math.max(0, time / total)) * (width - left - right);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(playheadX, 0);
  ctx.lineTo(playheadX, top + TRACKS.length * rowHeight);
  ctx.stroke();
}

function updatePlayerTime(time) {
  if (!playerProject) return;

  const total = MusicAudio.getTotalDuration(playerProject);
  const secondsPerBar = 60 / playerProject.bpm * 4;
  const bar = Math.min(playerProject.bars - 1, Math.floor(time / secondsPerBar));
  const lines = playerProject.lyrics.split(/\r?\n/);
  const line = (lines[bar] || "").trim();

  $("player-meta").textContent = `${playerProject.bpm} BPM · Mesure ${bar + 1} / ${playerProject.bars}`;
  $("player-lyric").textContent = line || "—";
  $("player-progress").max = total;
  $("player-progress").value = Math.min(time, total);
  $("player-time").textContent = `${formatDuration(time)} / ${formatDuration(total)}`;
  drawVisualizer(time);
  drawOverview(time);
}

function openPlayer(project, origin) {
  stopPlayback();
  playerProject = normalizeProject(deepClone(project));
  playerOrigin = origin || "home";
  playerBar = playerProject.rangeStart;
  $("player-title").textContent = playerProject.title || "Sans titre";
  $("range-start").max = playerProject.bars;
  $("range-end").max = playerProject.bars;
  $("range-start").value = playerProject.rangeStart + 1;
  $("range-end").value = playerProject.rangeEnd + 1;
  populateBarSelect($("player-bar"), playerProject.bars, playerBar);
  setPlayerMessage("");
  renderFormulaFields($("live-formula-fields"), playerProject, () => {
    if (playback) setPlayerMessage("Modification en direct…");
  });
  renderLiveGrid();
  updatePlayerTime(getRangeStartTime());
  showScreen("screen-player");
}

function finishPlayback() {
  stopPlayback();
  updatePlayerTime(getRangeEndTime());
  setPlayerMessage("Lecture terminée ✔", "ok");
}

async function startPlayer() {
  if (!playerProject) return;

  const formulaError = formulasError(playerProject);
  if (formulaError) {
    setPlayerMessage(`Formule invalide : ${formulaError}`, "error");
    return;
  }

  stopPlayback();
  const request = ++playbackRequest;
  setPlayerMessage("Lecture…");

  try {
    const controller = await MusicAudio.startPlayback(playerProject, {
      loop: $("loop-enabled").checked
    });
    if (request !== playbackRequest) {
      controller.stop();
      return;
    }

    playback = controller;
    $("btn-play").classList.add("hidden");
    $("btn-stop").classList.remove("hidden");

    const tick = () => {
      if (!playback || playback !== controller) return;
      const time = controller.getPosition();
      updatePlayerTime(time);

      if (controller.ended) {
        finishPlayback();
        return;
      }

      playerRAF = requestAnimationFrame(tick);
    };

    playerRAF = requestAnimationFrame(tick);
  } catch (error) {
    setPlayerMessage(error.message || "Impossible de lancer la lecture.", "error");
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportPlayer() {
  if (!playerProject) return;

  const formulaError = formulasError(playerProject);
  if (formulaError) {
    setPlayerMessage(`Formule invalide : ${formulaError}`, "error");
    return;
  }

  stopPlayback();
  updatePlayerTime(getRangeStartTime());
  const button = $("btn-export");
  button.disabled = true;
  setPlayerMessage("Rendu audio en cours…");

  try {
    const blob = await MusicAudio.renderProjectToWav(playerProject);
    const filename = (playerProject.title || "instrumentale")
      .replace(/[^\w\-À-ÿ ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") + ".wav";
    downloadBlob(blob, filename);
    setPlayerMessage(`WAV exporté ✔ (${(blob.size / 1048576).toFixed(1)} Mo)`, "ok");
  } catch (error) {
    setPlayerMessage(error.message || "Échec de l’export WAV.", "error");
  } finally {
    button.disabled = false;
  }
}

function saveLiveVersion() {
  if (!playerProject) return;

  const hasSteps = TRACKS.some(track => playerProject.patterns[track.id].some(Boolean));
  if (!hasSteps) {
    setPlayerMessage("Active au moins un pas avant d’enregistrer.", "error");
    return;
  }

  const live = deepClone(playerProject);
  live.id = newId();
  live.title = `${live.title || "Instrumentale"} — live`;
  upsertProject(live);
  setPlayerMessage("Version live enregistrée ✔", "ok");
}

function bindEvents() {
  $("btn-new").addEventListener("click", () => openEditor(null, "home"));
  $("btn-library").addEventListener("click", () => {
    renderLibrary();
    showScreen("screen-library");
  });
  $("btn-library-back").addEventListener("click", () => showScreen("screen-home"));

  $("btn-save").addEventListener("click", () => {
    if (!validateEditor(true)) return;
    upsertProject(deepClone(currentProject));
    setEditorMessage("Enregistré dans mes instrumentales ✔", "ok");
  });

  $("btn-preview").addEventListener("click", () => {
    if (validateEditor(false)) openPlayer(currentProject, "editor");
  });

  $("btn-editor-back").addEventListener("click", () => {
    if (editorOrigin === "library") {
      renderLibrary();
      showScreen("screen-library");
    } else {
      showScreen("screen-home");
    }
  });

  $("project-bars").addEventListener("change", () => {
    const bars = Math.round(clamp($("project-bars").value, 1, 128, currentProject.bars));
    currentProject = resizeProject(currentProject, bars);
    collectEditor();
    $("project-bars").value = currentProject.bars;
    editorBar = Math.min(editorBar, currentProject.bars - 1);
    populateBarSelect($("editor-bar"), currentProject.bars, editorBar);
    renderTrackGrid();
  });

  $("project-bpm").addEventListener("change", () => {
    collectEditor();
    $("project-bpm").value = currentProject.bpm;
  });

  $("editor-bar").addEventListener("change", () => {
    editorBar = Number($("editor-bar").value);
    renderTrackGrid();
  });

  $("btn-copy-bar").addEventListener("click", () => {
    copiedBar = copyBar(currentProject, editorBar);
    setEditorMessage(`Mesure ${editorBar + 1} copiée ✔`, "ok");
  });

  $("btn-paste-bar").addEventListener("click", () => {
    if (!copiedBar) {
      setEditorMessage("Copie d’abord une mesure.", "error");
      return;
    }
    pasteBar(currentProject, editorBar);
    renderTrackGrid();
    setEditorMessage(`Mesure ${editorBar + 1} collée ✔`, "ok");
  });

  $("btn-apply-all").addEventListener("click", () => {
    if (!confirm(`Appliquer le pattern de la mesure ${editorBar + 1} à toutes les mesures ?`)) return;
    applyBarToAll(currentProject, editorBar);
    renderTrackGrid();
    setEditorMessage("Pattern appliqué à toutes les mesures ✔", "ok");
  });

  $("player-bar").addEventListener("change", () => {
    playerBar = Number($("player-bar").value);
    renderLiveGrid();
  });

  $("btn-live-copy").addEventListener("click", () => {
    copiedBar = copyBar(playerProject, playerBar);
    setPlayerMessage(`Mesure ${playerBar + 1} copiée ✔`, "ok");
  });

  $("btn-live-paste").addEventListener("click", () => {
    if (!copiedBar) {
      setPlayerMessage("Copie d’abord une mesure.", "error");
      return;
    }
    pasteBar(playerProject, playerBar);
    renderLiveGrid();
    setPlayerMessage(`Mesure ${playerBar + 1} collée ✔`, "ok");
  });

  $("btn-live-apply-all").addEventListener("click", () => {
    if (!confirm(`Appliquer le pattern de la mesure ${playerBar + 1} à toutes les mesures ?`)) return;
    applyBarToAll(playerProject, playerBar);
    renderLiveGrid();
    setPlayerMessage("Pattern appliqué à toutes les mesures ✔", "ok");
  });

  $("range-start").addEventListener("change", onPlayerRangeChange);
  $("range-end").addEventListener("change", onPlayerRangeChange);

  $("btn-play").addEventListener("click", startPlayer);
  $("btn-stop").addEventListener("click", () => {
    stopPlayback();
    updatePlayerTime(getRangeStartTime());
    setPlayerMessage("Lecture arrêtée.");
  });
  $("btn-export").addEventListener("click", exportPlayer);
  $("btn-save-live").addEventListener("click", saveLiveVersion);
  $("btn-test-formula").addEventListener("click", testFormula);
  $("loop-enabled").addEventListener("change", () => {
    if (playback) {
      stopPlayback();
      startPlayer();
    }
  });

  $("btn-player-back").addEventListener("click", () => {
    stopPlayback();
    if (playerOrigin === "editor") openEditor(playerProject, editorOrigin);
    else if (playerOrigin === "library") {
      renderLibrary();
      showScreen("screen-library");
    } else {
      showScreen("screen-home");
    }
  });
}

bindEvents();
showScreen("screen-home");
