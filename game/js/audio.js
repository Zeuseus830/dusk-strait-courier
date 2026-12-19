/*
 * audio.js — every sound is synthesised with WebAudio: a puttering engine
 * whose note follows the throttle, wind that rises with speed, a soft
 * chime for each delivered ring, and a thump for a heavy arrival.
 * Nothing is loaded from disk or network.
 */
(function (global) {
  "use strict";

  function createAudio() {
    var ctx = null, engineOsc = null, engineGain = null,
        windGain = null, muted = false;

    function start() {
      if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();

      engineOsc = ctx.createOscillator();
      engineOsc.type = "sawtooth";
      var engineFilter = ctx.createBiquadFilter();
      engineFilter.type = "lowpass";
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
      engineOsc.start();

      // Wind: looped filtered noise, gain follows airspeed.
      var len = ctx.sampleRate * 2;
      var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      var wind = ctx.createBufferSource();
      wind.buffer = buffer;
      wind.loop = true;
      var windFilter = ctx.createBiquadFilter();
      windFilter.type = "bandpass";
      windFilter.frequency.value = 700;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      wind.connect(windFilter).connect(windGain).connect(ctx.destination);
      wind.start();
    }

    function update(plane, flying) {
      if (!ctx || muted) return;
      var t = ctx.currentTime;
      var rpm = flying ? 0.25 + plane.throttle * 0.75 : 0;
      engineOsc.frequency.setTargetAtTime(52 + rpm * 88, t, 0.08);
      engineGain.gain.setTargetAtTime(flying ? 0.028 + rpm * 0.05 : 0, t, 0.1);
      windGain.gain.setTargetAtTime(
        flying ? Math.min(0.09, plane.speed / 900) : 0, t, 0.15);
    }

    function chime() {
      if (!ctx || muted) return;
      [880, 1318].forEach(function (freq, i) {
        var osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        var t = ctx.currentTime + i * 0.09;
        gain.gain.setValueAtTime(0.12, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.6);
      });
    }

    function thump(hard) {
      if (!ctx || muted) return;
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hard ? 70 : 95, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(hard ? 0.3 : 0.16, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    }

    return {
      start: start,
      update: update,
      chime: chime,
      thump: thump,
      toggleMute: function () { muted = !muted; return muted; }
    };
  }

  global.DuskAudio = { createAudio: createAudio };
})(window);
