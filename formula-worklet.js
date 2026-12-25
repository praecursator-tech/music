class FormulaVoiceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.duration = Number(opts.duration) || 0.2;
    this.frame = 0;
    this.phase = 0;
    this.filterState = 0;
    this.frequency = 220;
    this.amplitude = 0.2;
    this.alpha = 0.1;
    this.frequencyFn = this.compile(opts.frequency, "220");
    this.amplitudeFn = this.compile(opts.amplitude, "0.2");
    this.filterFn = this.compile(opts.filter, "2000");
  }

  compile(expression, fallback) {
    try {
      if (!globalThis.Formula) throw new Error("Formula non chargée");
      return globalThis.Formula.compile(expression || fallback);
    } catch (e) {
      return () => fallback;
    }
  }

  evaluate(fn, fallback) {
    try {
      const value = fn({ t: this.frame / sampleRate });
      return Number.isFinite(value) ? value : fallback;
    } catch (e) {
      return fallback;
    }
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const channel = output[0];
    const nyquist = sampleRate / 2;

    for (let i = 0; i < channel.length; i++) {
      if (this.frame % 32 === 0) {
        this.frequency = Math.max(20, Math.min(nyquist, this.evaluate(this.frequencyFn, 220)));
        this.amplitude = Math.max(0, Math.min(1, this.evaluate(this.amplitudeFn, 0.2)));
        const cutoff = Math.max(20, Math.min(nyquist, this.evaluate(this.filterFn, 2000)));
        this.alpha = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate);
      }

      this.phase += 2 * Math.PI * this.frequency / sampleRate;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;

      const sine = Math.sin(this.phase);
      this.filterState += this.alpha * (sine - this.filterState);
      const time = this.frame / sampleRate;
      channel[i] = time <= this.duration ? this.filterState * this.amplitude : 0;
      this.frame++;
    }

    return true;
  }
}

registerProcessor("formula-voice", FormulaVoiceProcessor);
