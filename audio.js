const MusicAudio = (() => {
  "use strict";

  const STEPS_PER_BAR = 16;
  const DRUM_TRACKS = ["kick", "snare", "hihat"];
  const TONAL_TRACKS = ["bass", "lead"];
  const FORMULA_TRACK = "formula";
  const ALL_TRACKS = [...DRUM_TRACKS, ...TONAL_TRACKS, FORMULA_TRACK];

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || min));
  }

  function midiToFreq(note) {
    return 440 * Math.pow(2, (Number(note) - 69) / 12);
  }

  function getTotalSteps(project) {
    const bars = clamp(project.bars, 1, 128);
    return Math.round(bars) * STEPS_PER_BAR;
  }

  function getSecondsPerStep(project) {
    const bpm = clamp(project.bpm, 40, 220);
    return 60 / bpm / 4;
  }

  function getTotalDuration(project) {
    return getTotalSteps(project) * getSecondsPerStep(project);
  }

  function getPlaybackRange(project) {
    const bars = Math.round(clamp(project.bars, 1, 128));
    const startBar = Math.max(0, Math.min(bars - 1, Math.round(Number(project.rangeStart) || 0)));
    const endBar = Math.max(
      startBar,
      Math.min(bars - 1, Math.round(Number(project.rangeEnd === undefined ? bars - 1 : project.rangeEnd)))
    );

    return {
      startBar,
      endBar,
      firstStep: startBar * STEPS_PER_BAR,
      lastStep: endBar * STEPS_PER_BAR + STEPS_PER_BAR - 1
    };
  }

  function buildStepEvents(project, step) {
    const events = [];
    if (!Number.isInteger(step) || step < 0 || step >= getTotalSteps(project)) return events;

    const secondsPerStep = getSecondsPerStep(project);
    const tracks = ALL_TRACKS;

    for (const track of tracks) {
      const pattern = project.patterns && Array.isArray(project.patterns[track])
        ? project.patterns[track]
        : [];
      if (!pattern[step]) continue;

      const event = {
        track,
        step,
        time: 0,
        duration: track === "kick" ? 0.25 : track === "snare" ? 0.18 : 0.07
      };

      if (track === "bass" || track === "lead") {
        const fallback = track === "bass" ? 36 : 60;
        event.note = Number(project.notes && project.notes[track]) || fallback;
        event.duration = track === "bass" ? secondsPerStep * 1.8 : secondsPerStep * 0.9;
      } else if (track === FORMULA_TRACK) {
        event.duration = secondsPerStep * 0.9;
        event.formulas = project.formulas || {};
      }

      events.push(event);
    }

    return events;
  }

  function buildEvents(project) {
    const events = [];
    const secondsPerStep = getSecondsPerStep(project);

    for (let step = 0; step < getTotalSteps(project); step++) {
      for (const event of buildStepEvents(project, step)) {
        event.time = step * secondsPerStep;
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

  const workletContexts = new WeakSet();

  function hasFormulaEvents(project) {
    return Boolean(
      project.patterns &&
      Array.isArray(project.patterns.formula) &&
      project.patterns.formula.some(Boolean)
    );
  }

  async function ensureFormulaWorklet(ctx) {
    if (workletContexts.has(ctx)) return;
    if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") {
      throw new Error("Les formules nécessitent AudioWorklet.");
    }
    await ctx.audioWorklet.addModule("formula.js");
    await ctx.audioWorklet.addModule("formula-worklet.js");
    workletContexts.add(ctx);
  }

  function scheduleFormula(ctx, event, when, destination, cleanup) {
    const formulas = event.formulas || {};
    const node = new AudioWorkletNode(ctx, "formula-voice", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        duration: event.duration,
        frequency: formulas.frequency || "220",
        amplitude: formulas.amplitude || "0.2",
        filter: formulas.filter || "2000"
      }
    });
    node.connect(destination);

    if (cleanup) {
      const delay = Math.max(0, (when - ctx.currentTime + event.duration + 0.05) * 1000);
      setTimeout(() => {
        try { node.disconnect(); } catch (e) {}
      }, delay);
    }
  }

  function scheduleEvent(ctx, event, when, destination, noiseBuffer, cleanup) {
    if (event.track === "kick") scheduleKick(ctx, when, destination);
    else if (event.track === "snare") scheduleSnare(ctx, when, destination, noiseBuffer);
    else if (event.track === "hihat") scheduleHihat(ctx, when, destination, noiseBuffer);
    else if (event.track === FORMULA_TRACK) scheduleFormula(ctx, event, when, destination, cleanup);
    else scheduleTonal(ctx, event, when, destination);
  }

  function scheduleProject(ctx, project, destination, startTime) {
    const noiseBuffer = createNoiseBuffer(ctx);
    const events = buildEvents(project);

    for (const event of events) {
      scheduleEvent(ctx, event, startTime + event.time, destination, noiseBuffer);
    }

    return events;
  }

  async function startPlayback(project, options) {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error("La lecture audio n’est pas disponible dans ce navigateur.");
    }

    const ctx = new AudioContextClass();
    await ctx.resume();
    if (hasFormulaEvents(project)) await ensureFormulaWorklet(ctx);
    const master = ctx.createGain();
    master.gain.value = 0.8;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    master.connect(analyser);
    analyser.connect(ctx.destination);

    const noiseBuffer = createNoiseBuffer(ctx);
    const range = getPlaybackRange(project);
    const secondsPerStep = getSecondsPerStep(project);
    const secondsPerBar = secondsPerStep * STEPS_PER_BAR;
    const duration = (range.lastStep - range.firstStep + 1) * secondsPerStep;
    const startTime = ctx.currentTime + 0.08;
    let nextStep = range.firstStep;
    let nextStepTime = startTime;
    let loop = Boolean(options && options.loop);
    let ended = false;
    let timer = null;

    function scheduleAhead() {
      const horizon = ctx.currentTime + 0.12;

      while (nextStepTime < horizon) {
        if (nextStep > range.lastStep) {
          if (loop) {
            nextStep = range.firstStep;
          } else {
            ended = true;
            if (timer) {
              clearInterval(timer);
              timer = null;
            }
            break;
          }
        }

        for (const event of buildStepEvents(project, nextStep)) {
          scheduleEvent(ctx, event, nextStepTime, master, noiseBuffer, true);
        }

        nextStep++;
        nextStepTime += secondsPerStep;
      }
    }

    scheduleAhead();
    timer = setInterval(scheduleAhead, 25);

    return {
      context: ctx,
      startTime,
      duration,
      analyser,
      get ended() { return ended; },
      getPosition: () => {
        const elapsed = Math.max(0, ctx.currentTime - startTime);
        const relative = loop ? elapsed % duration : Math.min(elapsed, duration);
        return range.startBar * secondsPerBar + relative;
      },
      setLoop: value => { loop = Boolean(value); },
      stop: () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        return ctx.close();
      }
    };
  }

  async function previewFormula(project, options) {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error("La lecture audio n’est pas disponible dans ce navigateur.");
    }

    const ctx = new AudioContextClass();
    await ctx.resume();

    try {
      await ensureFormulaWorklet(ctx);
      const master = ctx.createGain();
      master.gain.value = 0.8;
      master.connect(ctx.destination);
      const duration = options && options.duration ? Number(options.duration) : 1.5;
      const event = {
        track: FORMULA_TRACK,
        step: 0,
        time: 0,
        duration,
        formulas: project.formulas || {}
      };
      scheduleFormula(ctx, event, ctx.currentTime + 0.05, master, null, true);

      return {
        context: ctx,
        duration,
        stop: () => ctx.close()
      };
    } catch (error) {
      await ctx.close();
      throw error;
    }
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
    if (hasFormulaEvents(project)) await ensureFormulaWorklet(ctx);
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
    getPlaybackRange,
    buildStepEvents,
    buildEvents,
    startPlayback,
    previewFormula,
    encodeWav,
    renderProjectToWav
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = MusicAudio;
}
