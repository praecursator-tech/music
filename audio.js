const MusicAudio = (() => {
  "use strict";

  const STEPS_PER_BAR = 16;
  const DRUM_TRACKS = ["kick", "snare", "hihat"];
  const TONAL_TRACKS = ["bass", "lead"];

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || min));
  }

  function midiToFreq(note) {
    return 440 * Math.pow(2, (Number(note) - 69) / 12);
  }

  function getTotalSteps(project) {
    const bars = clamp(project.bars, 1, 8);
    return Math.round(bars) * STEPS_PER_BAR;
  }

  function getSecondsPerStep(project) {
    const bpm = clamp(project.bpm, 40, 220);
    return 60 / bpm / 4;
  }

  function getTotalDuration(project) {
    return getTotalSteps(project) * getSecondsPerStep(project);
  }

  function buildEvents(project) {
    const events = [];
    const secondsPerStep = getSecondsPerStep(project);
    const totalSteps = getTotalSteps(project);
    const tracks = [...DRUM_TRACKS, ...TONAL_TRACKS];

    for (const track of tracks) {
      const pattern = project.patterns && Array.isArray(project.patterns[track])
        ? project.patterns[track]
        : [];

      for (let step = 0; step < totalSteps; step++) {
        if (!pattern[step]) continue;

        const event = {
          track,
          step,
          time: step * secondsPerStep,
          duration: track === "kick" ? 0.25 : track === "snare" ? 0.18 : 0.07
        };

        if (track === "bass" || track === "lead") {
          const fallback = track === "bass" ? 36 : 60;
          event.note = Number(project.notes && project.notes[track]) || fallback;
          event.duration = track === "bass" ? secondsPerStep * 1.8 : secondsPerStep * 0.9;
        }

        events.push(event);
      }
    }

    return events.sort((a, b) => a.time - b.time);
  }

  function createNoiseBuffer(ctx) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 123456789;

    for (let i = 0; i < data.length; i++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }

    return buffer;
  }

  function applyEnvelope(gain, when, peak, duration) {
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  }

  function scheduleKick(ctx, when, destination) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(150, when);
    oscillator.frequency.exponentialRampToValueAtTime(45, when + 0.12);
    gain.gain.setValueAtTime(0.8, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.25);
    oscillator.connect(gain).connect(destination);
    oscillator.start(when);
    oscillator.stop(when + 0.26);
  }

  function scheduleSnare(ctx, when, destination, noiseBuffer) {
    const noise = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const noiseGain = ctx.createGain();
    noise.buffer = noiseBuffer;
    filter.type = "highpass";
    filter.frequency.value = 1200;
    applyEnvelope(noiseGain, when, 0.45, 0.18);
    noise.connect(filter).connect(noiseGain).connect(destination);
    noise.start(when);
    noise.stop(when + 0.19);

    const oscillator = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = 180;
    applyEnvelope(bodyGain, when, 0.2, 0.1);
    oscillator.connect(bodyGain).connect(destination);
    oscillator.start(when);
    oscillator.stop(when + 0.11);
  }

  function scheduleHihat(ctx, when, destination, noiseBuffer) {
    const noise = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    noise.buffer = noiseBuffer;
    filter.type = "highpass";
    filter.frequency.value = 7000;
    applyEnvelope(gain, when, 0.18, 0.07);
    noise.connect(filter).connect(gain).connect(destination);
    noise.start(when);
    noise.stop(when + 0.08);
  }

  function scheduleTonal(ctx, event, when, destination) {
    const oscillator = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    oscillator.type = event.track === "bass" ? "triangle" : "square";
    oscillator.frequency.value = midiToFreq(event.note);
    filter.type = "lowpass";
    filter.frequency.value = event.track === "bass" ? 800 : 2400;
    applyEnvelope(gain, when, event.track === "bass" ? 0.35 : 0.12, event.duration);
    oscillator.connect(filter).connect(gain).connect(destination);
    oscillator.start(when);
    oscillator.stop(when + event.duration + 0.02);
  }

  function scheduleProject(ctx, project, destination, startTime) {
    const noiseBuffer = createNoiseBuffer(ctx);
    const events = buildEvents(project);

    for (const event of events) {
      const when = startTime + event.time;
      if (event.track === "kick") scheduleKick(ctx, when, destination);
      else if (event.track === "snare") scheduleSnare(ctx, when, destination, noiseBuffer);
      else if (event.track === "hihat") scheduleHihat(ctx, when, destination, noiseBuffer);
      else scheduleTonal(ctx, event, when, destination);
    }

    return events;
  }

  async function startPlayback(project) {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error("La lecture audio n’est pas disponible dans ce navigateur.");
    }

    const ctx = new AudioContextClass();
    await ctx.resume();
    const master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
    const startTime = ctx.currentTime + 0.08;
    scheduleProject(ctx, project, master, startTime);

    return {
      context: ctx,
      startTime,
      duration: getTotalDuration(project),
      stop: () => ctx.close()
    };
  }

  function encodeWav(buffer) {
    const channels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const length = buffer.length;
    const bytesPerSample = 2;
    const blockAlign = channels * bytesPerSample;
    const dataSize = length * blockAlign;
    const arrayBuffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(arrayBuffer);

    function writeString(offset, value) {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
    }

    writeString(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, dataSize, true);

    const channelData = [];
    for (let channel = 0; channel < channels; channel++) {
      channelData.push(buffer.getChannelData(channel));
    }

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let channel = 0; channel < channels; channel++) {
        const sample = Math.max(-1, Math.min(1, channelData[channel][i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }

    return new Blob([view], { type: "audio/wav" });
  }

  async function renderProjectToWav(project) {
    const OfflineContextClass = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!OfflineContextClass) {
      throw new Error("L’export WAV n’est pas disponible dans ce navigateur.");
    }

    const sampleRate = 44100;
    const duration = getTotalDuration(project);
    const length = Math.max(1, Math.ceil(duration * sampleRate));
    const ctx = new OfflineContextClass(2, length, sampleRate);
    const master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
    scheduleProject(ctx, project, master, 0);
    const buffer = await ctx.startRendering();
    return encodeWav(buffer);
  }

  return {
    STEPS_PER_BAR,
    midiToFreq,
    getTotalSteps,
    getSecondsPerStep,
    getTotalDuration,
    buildEvents,
    startPlayback,
    encodeWav,
    renderProjectToWav
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = MusicAudio;
}
