/* Fart Synth: touch controls, Web Audio, recording and live visualizers. */
(function () {
  'use strict';
  var L = window.FartLib;
  var $ = function (id) { return document.getElementById(id); };

  var SLIDERS = [
    ['pressure', 'Pressure', 0, 1, 0.01],
    ['wetness', 'Wetness', 0, 1, 0.01],
    ['tightness', 'Tightness', 0, 1, 0.01],
    ['duration', 'Duration', 0.3, 5, 0.1],
    ['clench', 'Clench (muscle)', 0, 1, 0.01],
    ['gas', 'Gas volume', 0, 1, 0.01],
    ['thickness', 'Thickness', 0, 1, 0.01],
    ['mass', 'Solid mass', 0, 1, 0.01],
    ['cheek', 'Cheek size', 0, 1, 0.01],
    ['sputter', 'Sputter', 0, 1, 0.01],
    ['rhythm', 'Rhythm', 0, 1, 0.01],
    ['deflate', 'Deflation', 0, 1, 0.01],
    ['breathiness', 'Breathiness', 0, 1, 0.01],
    ['flab', 'Flab (valve mass)', 0, 1, 0.01],
    ['wobble', 'Wobble', 0, 1, 0.01],
    ['thump', 'Body thump', 0, 1, 0.01],
    ['squeeze', 'Cheek squeeze', 0, 1, 0.01],
    ['rumble', 'Gut rumble', 0, 1, 0.01]
  ];
  // where you are and who is listening (kept when you pick a preset)
  var ENV_SLIDERS = [
    ['mix', 'Room mix', 0, 1, 0.01],
    ['distance', 'Listener distance', 0.5, 8, 0.1],
    ['angle', 'Listener angle', 0, 180, 1]
  ];
  var VERDICTS = [
    ['Barely a whisper. Plausible deniability intact.', 'The cat looked up. Briefly.', 'A polite little puff.'],
    ['Solid effort. Someone said "excuse you".', 'Clearly audible from the hallway.', 'A respectable toot. Blame the dog.'],
    ['The windows rattled.', 'Registered on a nearby seismograph.', 'That one has its own weather system.']
  ];
  var WET_VERDICTS = [
    'That last bubble was a warning.', 'The seat needs a wipe.', 'Never trust a fart.',
    'That came with gravy.', 'You might want to check your shorts.'
  ];

  var params = {};
  var k;
  for (k in L.DEFAULTS) params[k] = L.DEFAULTS[k];
  var presetName = 'Custom';

  var ctx = null, node = null, analyser = null, mode = null;
  var initPromise = null, gate = false, live = 1, pendingDuration = 0;
  var vis = { x: 0, flow: 0, pressure: 0, level: 0, bubbles: 0, hiss: 0, gate: 0, cheek: 0.5, wet: 0, muffle: 'none' };
  var smooth = { x: 0, flow: 0, pressure: 0, level: 0, hiss: 0, gas: 1, x1: 0, x2: 0, clench: 0.3, tube: [0, 0, 0, 0] };
  var liveClench = 0, clenchX0 = null, clenchHeld = false, dragClench = 0;
  var lastRec = null, lastRate = 48000, lastRecName = 'custom';
  var tootStart = 0, blocks = 0, releaseTimer = null, verdictTimer = null;
  var takeName, takeVolume, takeWetness, lastVerdict, lastVolume, replayGain, wasVolume = params.volume;
  var anatomyFrames = [], replayStart = 0, replayIndex = 0;

  // ---------- UI construction ----------
  var sliderEls = {};
  SLIDERS.map(function (s, i) { return [s, i < 4 ? 'quick' : 'sliders']; }).concat(ENV_SLIDERS.map(function (s) { return [s, 'envSliders']; })).forEach(function (pair) {
    var s = pair[0];
    var wrap = document.createElement('div');
    wrap.className = 'sl';
    var id = 's_' + s[0];
    wrap.innerHTML = '<label for="' + id + '">' + s[1] + '</label><input type="range" id="' + id + '" min="' + s[2] + '" max="' + s[3] + '" step="' + s[4] + '"><output></output>';
    $(pair[1]).appendChild(wrap);
    var input = wrap.querySelector('input'), out = wrap.querySelector('output');
    sliderEls[s[0]] = { input: input, out: out };
    input.addEventListener('input', function () {
      params[s[0]] = parseFloat(input.value);
      if (L.ENV_KEYS.indexOf(s[0]) < 0) markPreset('Custom');
      refreshOutputs();
      pushParams();
    });
  });
  // Order matches the frames of the pad sprite sheet.
  var presetNames = ['Mudslide', 'Squeaker', 'Wet One', 'Rumbler', 'Trumpet', 'Blowout',
    'Machine Gun', 'Bathtub', 'Silent But Deadly', 'Bean Burrito', 'Little Extra', 'Aftershock'];
  presetNames.forEach(function (name, i) {
    var b = document.createElement('button');
    b.textContent = shortName(name);
    b.title = name + ' · ' + fmt('duration', L.PRESETS[name].duration);
    b.style.setProperty('--icon', 100 * i / (presetNames.length - 1) + '%');
    if (i < 9) b.setAttribute('aria-keyshortcuts', String(i + 1));
    b.dataset.preset = name;
    $('presets').appendChild(b);
  });
  var presetButtons = document.querySelectorAll('button[data-preset]');
  presetButtons.forEach(function (b) {
    b.addEventListener('click', function () { applyPreset(b.dataset.preset); autoToot(); });
  });
  function shortName(name) { return name === 'Silent But Deadly' ? 'Silent Killer' : name; }
  Array.prototype.forEach.call(document.querySelectorAll('#muffle button'), function (b) {
    b.addEventListener('click', function () { params.muffle = b.dataset.m; markPreset('Custom'); refreshOutputs(); pushParams(); });
  });
  function buildChoice(id, key, table, first) {
    Object.keys(table).forEach(function (k2) {
      var b = document.createElement('button');
      b.dataset.v = k2;
      b.textContent = table[k2] ? table[k2].label : first;
      b.addEventListener('click', function () { params[key] = k2; refreshOutputs(); pushParams(); });
      $(id).appendChild(b);
    });
  }
  buildChoice('seat', 'seat', L.SEATS, 'Standing');
  buildChoice('room', 'room', L.ROOMS, 'Dry (outdoors)');
  $('volume').addEventListener('input', function () { setVolume(parseFloat(this.value)); });
  $('mute').addEventListener('click', function () { setVolume(params.volume ? 0 : wasVolume); });
  function setVolume(value) {
    params.volume = value;
    if (value) wasVolume = value;
    if (gate) takeVolume = Math.max(takeVolume, value);
    if (replaySrc) replayGain.gain.setTargetAtTime(value / (lastVolume || 1), ctx.currentTime, 0.01);
    refreshOutputs();
    pushParams();
  }
  function updateRange(input, value) {
    input.value = value;
    input.style.setProperty('--val', 100 * (value - input.min) / (input.max - input.min) + '%');
  }
  document.querySelectorAll('[data-dialog]').forEach(function (b) {
    b.addEventListener('click', function () { $(b.dataset.dialog).showModal(); });
  });
  document.querySelectorAll('dialog').forEach(function (d) {
    d.querySelector('.close').addEventListener('click', function () { d.close(); });
    d.addEventListener('click', function (e) {
      if (e.target !== d) return;
      var rect = d.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) d.close();
    });
  });
  function fmt(key, v) {
    if (key === 'duration') return v.toFixed(1) + 's';
    if (key === 'gas') return Math.round(L.gasMl(v)) + 'mL';
    if (key === 'distance') return v.toFixed(1) + ' m';
    if (key === 'angle') return angleName(v);
    return Math.round(v * 100) + '%';
  }
  function angleName(v) { return Math.round(v) + '° ' + (v < 45 ? 'behind' : v < 135 ? 'side' : 'front'); }
  function refreshOutputs() {
    SLIDERS.concat(ENV_SLIDERS).forEach(function (s) {
      var e = sliderEls[s[0]];
      updateRange(e.input, params[s[0]]);
      e.out.textContent = fmt(s[0], params[s[0]]);
      e.input.setAttribute('aria-valuetext', e.out.textContent);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#muffle button'), function (b) {
      b.classList.toggle('on', b.dataset.m === params.muffle);
      b.setAttribute('aria-pressed', String(b.dataset.m === params.muffle));
    });
    ['seat', 'room'].forEach(function (key) {
      Array.prototype.forEach.call(document.querySelectorAll('#' + key + ' button'), function (b) {
        b.classList.toggle('on', b.dataset.v === params[key]);
        b.setAttribute('aria-pressed', String(b.dataset.v === params[key]));
      });
    });
    updateRange($('volume'), params.volume);
    $('volumeOut').textContent = fmt('volume', params.volume);
    $('mute').querySelector('use').setAttribute('href', params.volume ? '#speaker' : '#muted');
    $('mute').title = params.volume ? 'Mute' : 'Unmute';
    $('mute').setAttribute('aria-label', $('mute').title);
    $('seconds').textContent = fmt('duration', params.duration);
  }
  function markPreset(name) {
    presetName = name;
    $('soundName').textContent = shortName(name);
    $('readout').hidden = true;
    presetButtons.forEach(function (b) {
      b.classList.toggle('on', b.dataset.preset === name);
      b.setAttribute('aria-pressed', String(b.dataset.preset === name));
    });
  }
  function applyPreset(name) {
    var p = L.PRESETS[name];
    for (var key in L.DEFAULTS) if (L.ENV_KEYS.indexOf(key) < 0) params[key] = (key in p) ? p[key] : L.DEFAULTS[key];
    markPreset(name);
    refreshOutputs();
    pushParams();
  }
  function randomize() {
    var r = Math.random;
    params.pressure = 0.35 + 0.6 * r();
    params.tightness = r();
    params.clench = r() * 0.7;
    params.gas = 0.3 + r() * 0.7;
    params.wetness = r() < 0.5 ? r() * 0.3 : r();
    params.thickness = r();
    params.mass = r() < 0.2 ? 0.15 + r() * 0.6 : 0;
    params.cheek = r();
    params.duration = 0.6 + r() * 2.6;
    params.sputter = r() * r();
    params.breathiness = r() < 0.8 ? r() * 0.35 : r();
    params.flab = r();
    params.wobble = r();
    params.rhythm = r() < 0.2 ? 0.3 + r() * 0.7 : 0;
    params.deflate = r() < 0.12 ? 1 : 0;
    params.thump = 0.2 + 0.7 * r();
    params.squeeze = r() * 0.8;
    params.rumble = r() * 0.6;
    var m = r();
    params.muffle = m < 0.8 ? 'none' : m < 0.9 ? 'blanket' : 'bathtub';
    markPreset('Custom');
    refreshOutputs();
    pushParams();
    autoToot();
  }

  // ---------- audio (mobile) ----------
  // One engine wrapper runs both inside the AudioWorklet and in the ScriptProcessor fallback. It times every audio
  // block and steps quality down when the phone can't keep up: 2 = full (2x oversampled physics), 1 = no
  // oversampling (~2x cheaper), 0 = "lite" (whole engine at half the output rate, upsampled; ~3x cheaper).
  // Switches happen between toots.
  function createRunner(Lib, sr, seed, startLevel) {
    var R = { level: -1, want: startLevel, auto: true, params: null, live: 1, clench: 0, e: null, half: false,
      pL: 0, pR: 0, tL: new Float32Array(4096), tR: new Float32Array(4096), busy: 0, actMs: 0, fake: -1, load: 0, events: [] };
    function setOS(e, os) {
      var fsI = e.fs * os, B = Lib.Biquad;
      e.os = os; e.dt = 1 / fsI; e.adhDecay = Math.exp(-1 / (0.05 * fsI));
      e.decim = new B().set('lp', e.fs * 0.42, 0.7, fsI); e.decim2 = new B().set('lp', e.fs * 0.42, 0.7, fsI);
      e.noiseLp = new B().set('lp', 2600, 0.6, fsI); e.wallLp = new B().set('lp', 700, 0.7, fsI);
      e.cheekLp = new B().set('lp', 900, 0.7, fsI); e.cheekNz = new B().set('bp', 1400, 0.8, fsI);
      e.smackBp = new B().set('bp', 1800, 1.2, fsI); e.sprayBp = new B().set('bp', 5200, 0.9, fsI);
      e.plugNz = new B().set('bp', 3800, 1.1, fsI);
      e.derive(); e.updateDynamics();
    }
    function build(level) {
      var half = level === 0;
      seed = (Math.imul(seed || 1, 1103515245) + 12345) >>> 0;
      var e = new Lib.FartEngine(half ? sr / 2 : sr, seed || 1);
      if (level === 1) setOS(e, 1);   // Lite keeps the stock 2x oversampling: the physics is only stable at 1x above ~28 kHz
      if (R.params) e.setParams(R.params);
      e.setLive(R.live); e.setLiveClench(R.clench);
      R.e = e; R.half = half; R.pL = 0; R.pR = 0;
      if (R.level !== level) R.events.push({ type: 'quality', level: level, auto: R.auto, load: R.load });
      R.level = level;
    }
    build(startLevel);
    function idle() { return !R.e.gate && !R.e.recording && !R.e.recDone; }
    R.msg = function (m) {
      var e = R.e;
      if (m.type === 'params') { R.params = m.params; e.setParams(m.params); }
      else if (m.type === 'on') { if (R.want !== R.level) build(R.want); R.e.noteOn(); }
      else if (m.type === 'off') e.noteOff();
      else if (m.type === 'live') { R.live = m.v; e.setLive(m.v); }
      else if (m.type === 'clench') { R.clench = m.v; e.setLiveClench(m.v); }
      else if (m.type === 'refill') e.refill();
      else if (m.type === 'quality') { R.auto = !!m.auto; R.want = m.auto ? 2 : m.level; if (idle() && R.want !== R.level) build(R.want); else R.events.push({ type: 'quality', level: R.level, auto: R.auto, load: R.load, pending: R.want }); }
      else if (m.type === 'fakeLoad') R.fake = m.v;
    };
    R.process = function (outL, outR, n) {
      var e = R.e, active = e.gate || e.recording, t0 = Date.now();
      if (!R.half) e.process(outL, n, outR);
      else {
        var h = n >> 1, a = R.tL, b = R.tR, pl = R.pL, pr = R.pR;
        e.process(a, h, b);
        for (var i = 0; i < h; i++) { var l = a[i], r = b[i]; outL[2 * i] = 0.5 * (pl + l); outL[2 * i + 1] = l; outR[2 * i] = 0.5 * (pr + r); outR[2 * i + 1] = r; pl = l; pr = r; }
        R.pL = pl; R.pR = pr;
      }
      e.vis.recordTime = e.recording ? e.recLen / e.fs : 0;
      if (active) {
        R.busy += Date.now() - t0; R.actMs += n / sr * 1000;
        if (R.actMs >= 1500) {
          R.load = R.fake >= 0 ? R.fake : R.busy / R.actMs; R.busy = 0; R.actMs = 0;
          R.events.push({ type: 'load', load: R.load, level: R.level });
          if (R.auto && R.load > 0.6 && R.want > 0 && R.want === R.level) R.want = R.level - 1;
        }
      }
      if (R.want !== R.level && idle()) build(R.want);
    };
    R.takeRec = function () { if (!R.e.recDone) return null; var r = R.e.takeRecording(); return r ? { samples: r, sr: R.e.fs } : null; };
    return R;
  }

  function workletSource() {
    return 'var FartLib = (' + L.createFartLib.toString() + ')();\n' +
      'var createRunner = ' + createRunner.toString() + ';\n' +
      'class FartProcessor extends AudioWorkletProcessor {\n' +
      '  constructor(opts) { super(); var q = opts && opts.processorOptions ? opts.processorOptions.level : 2;\n' +
      '    this.r = createRunner(FartLib, sampleRate, (Math.random() * 1e9) >>> 0, q == null ? 2 : q); this.n = 0; this.spare = new Float32Array(128); var self = this;\n' +
      '    this.port.onmessage = function (ev) { self.r.msg(ev.data); }; }\n' +
      '  process(inputs, outputs) { var ch = outputs[0], r = this.r, out = ch[0];\n' +
      '    if (this.spare.length < out.length) this.spare = new Float32Array(out.length);\n' +
      '    r.process(out, ch.length > 1 ? ch[1] : this.spare, out.length); for (var c = 2; c < ch.length; c++) ch[c].set(out);\n' +
      '    if ((++this.n & 3) === 0) this.port.postMessage({ type: "vis", vis: r.e.vis });\n' +
      '    while (r.events.length) this.port.postMessage(r.events.shift());\n' +
      '    var rec = r.takeRec(); if (rec) this.port.postMessage({ type: "rec", samples: rec.samples, sr: rec.sr }, [rec.samples[0].buffer, rec.samples[1].buffer]);\n' +
      '    return true; }\n' +
      '}\nregisterProcessor("fart-synth", FartProcessor);\n';
  }

  // rec = [left, right] Float32Arrays
  function onRecording(rec, sr) {
    lastRec = rec; lastRate = sr; lastRecName = takeName; lastVolume = takeVolume;
    if (gate) return;
    $('export').disabled = false; $('replay').disabled = false;
    var samples = rec[0], right = rec[1], sum = 0;
    for (var i = 0; i < samples.length; i++) { var mo = 0.5 * (samples[i] + right[i]); sum += mo * mo; }
    var rms = Math.sqrt(sum / Math.max(1, samples.length));
    var secs = samples.length / sr;
    var score = Math.min(10, rms * 30 / Math.max(takeVolume, 0.1) + secs * 1.2 + takeWetness * 1.5);
    var tier = score < 3.5 ? 0 : score < 7 ? 1 : 2;
    var lines = (takeWetness >= 0.65 ? WET_VERDICTS : VERDICTS[tier]).filter(function (line) { return line !== lastVerdict; });
    lastVerdict = lines[Math.floor(Math.random() * lines.length)];
    $('status').textContent = 'Ready';
    $('readout').textContent = score.toFixed(1) + '/10 · ' + lastVerdict;
    $('readout').hidden = false;
    clearTimeout(verdictTimer);
    verdictTimer = setTimeout(function () { $('readout').hidden = true; }, 3500);
  }

  var QS = location.search;
  var forceFallback = /[?&]fallback=1/.test(QS), forceData = /[?&]worklet=data/.test(QS);
  var qm = /[?&]quality=(high|medium|lite)/.exec(QS);
  var QNAMES = ['Lite', 'Medium', 'High'];
  var qualityAuto = !qm, qualityLevel = qm ? { high: 2, medium: 1, lite: 0 }[qm[1]] : 2, lastLoad = 0, workletVia = null;
  var runner = null, silentEl = null, sessionMode = 'none', unlockTaps = 0;
  var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // iOS: Web Audio follows the ringer (silent) switch unless the page's audio session is "playback".
  // Safari 17+ exposes navigator.audioSession; older iOS gets there by playing a looping silent <audio> element.
  function silentWavUrl() {
    var bytes = new Uint8Array(L.encodeWav(new Float32Array(400), 8000)), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return 'data:audio/wav;base64,' + btoa(s);
  }
  function playbackSession() {
    try { if (navigator.audioSession) { if (navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; sessionMode = 'audioSession'; return; } } catch (x) { /* ignore */ }
    if (!isIOS) return;
    if (!silentEl) {
      silentEl = document.createElement('audio');
      silentEl.setAttribute('playsinline', ''); silentEl.setAttribute('x-webkit-airplay', 'deny');
      silentEl.loop = true; silentEl.preload = 'auto'; silentEl.src = silentWavUrl();
    }
    if (silentEl.paused) { var p = silentEl.play(); if (p && p.catch) p.catch(function () { /* next tap retries */ }); }
    sessionMode = 'silent-audio';
  }
  function unlockAudio() {
    unlockTaps++;
    playbackSession();
    ensureAudio();
    if (ctx && ctx.state !== 'running') { var p = ctx.resume(); if (p && p.catch) p.catch(function () { /* retried on next tap */ }); }
    updateSoundHint();
  }
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(function (t) { document.addEventListener(t, unlockAudio, { capture: true, passive: true }); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      releaseControls();
      if (replaySrc) toggleReplay();
      if (silentEl && !silentEl.paused) silentEl.pause();
    }
  });
  function updateSoundHint() {
    var on = ctx && ctx.state === 'running';
    var h = $('soundHint');
    h.hidden = !ctx || on;
    if (!on) h.textContent = 'Sound paused. Tap to resume.' + (isIOS && !navigator.audioSession ? ' Still quiet? Turn off the silent switch.' : '');
  }

  function onEngineMsg(m) {
    if (m.type === 'vis') { vis = m.vis; blocks++; }
    else if (m.type === 'rec') onRecording(m.samples, m.sr);
    else if (m.type === 'quality') { if (m.pending != null || m.auto !== qualityAuto) return; qualityLevel = m.level; if (m.load) lastLoad = m.load; showQuality(); }
    else if (m.type === 'load') { lastLoad = m.load; showQuality(); }
  }
  function showQuality() {
    var b = $('quality');
    b.textContent = (qualityAuto ? 'Auto · ' : '') + QNAMES[qualityLevel];
    b.title = 'Sound quality' + (lastLoad ? ' · engine load ' + Math.round(lastLoad * 100) + '%' : '');
  }

  function ensureAudio() {
    if (initPromise) {
      if (ctx && ctx.state === 'suspended') { var rp = ctx.resume(); if (rp && rp.catch) rp.catch(function () {}); }
      return initPromise;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    // still inside the tap: resume and push one silent sample through, which is what unlocks output on iOS
    try { var pr = ctx.resume(); if (pr && pr.catch) pr.catch(function () {}); } catch (x) { /* ignore */ }
    try { var bs = ctx.createBufferSource(); bs.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); bs.connect(ctx.destination); bs.start(0); } catch (x) { /* ignore */ }
    ctx.onstatechange = updateSoundHint;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.6;
    analyser.connect(ctx.destination);
    initPromise = (async function () {
      if (!forceFallback && ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          // Blob URLs work over http(s); file:// pages (opaque origin) need the same module as a data: URL.
          var srcText = workletSource(), dataUrl = 'data:application/javascript;charset=utf-8,' + encodeURIComponent(srcText);
          if (forceData) { await ctx.audioWorklet.addModule(dataUrl); workletVia = 'data'; }
          else {
            try {
              var url = URL.createObjectURL(new Blob([srcText], { type: 'application/javascript' }));
              try { await ctx.audioWorklet.addModule(url); workletVia = 'blob'; } finally { URL.revokeObjectURL(url); }
            } catch (blobErr) {
              await ctx.audioWorklet.addModule(dataUrl); workletVia = 'data';
            }
          }
          node = new AudioWorkletNode(ctx, 'fart-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { level: qualityLevel } });
          node.port.onmessage = function (ev) { onEngineMsg(ev.data); };
          mode = 'worklet';
        } catch (err) {
          console.warn('AudioWorklet unavailable, using ScriptProcessor fallback:', err);
          node = null; workletVia = null;
        }
      }
      if (!node) {
        runner = createRunner(L, ctx.sampleRate, (Math.random() * 1e9) >>> 0, qualityLevel);
        node = ctx.createScriptProcessor(1024, 0, 2);
        node.onaudioprocess = function (ev) {
          var a = ev.outputBuffer.getChannelData(0), b = ev.outputBuffer.getChannelData(1);
          blocks++;
          runner.process(a, b, a.length);
          vis = runner.e.vis;
          while (runner.events.length) onEngineMsg(runner.events.shift());
          var rec = runner.takeRec(); if (rec) onRecording(rec.samples, rec.sr);
        };
        mode = 'scriptprocessor';
      }
      node.connect(analyser);
      $('engineBadge').textContent = (mode === 'worklet' ? 'AudioWorklet' : 'ScriptProcessor') + ' · ' + ctx.sampleRate + ' Hz';
      pushParams();
      send({ type: 'live', v: live });
      send({ type: 'clench', v: liveClench });
      if (!qualityAuto) send({ type: 'quality', auto: false, level: qualityLevel });
      if (gate) {
        tootStart = performance.now();
        send({ type: 'on' });
        if (pendingDuration) scheduleRelease(pendingDuration);
      }
      showQuality();
      updateSoundHint();
      if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (x) { /* needs another tap */ } }
    })();
    return initPromise;
  }

  function send(m) {
    if (!node) return;
    if (mode === 'worklet') node.port.postMessage(m);
    else if (runner) runner.msg(m);
  }

  function pushParams() { send({ type: 'params', params: Object.assign({}, params) }); }

  function transportLabel(button, active, icon, label) {
    button.querySelector('use').setAttribute('href', active ? '#stop' : '#' + icon);
    button.querySelector('span').textContent = active ? 'Stop' : label;
    button.classList.toggle('on', active);
  }
  function setGate(on) {
    pendingDuration = 0;
    clearTimeout(releaseTimer);
    if (on === gate) return;
    gate = on;
    $('toot').classList.toggle('active', on);
    document.body.classList.toggle('playing', on);
    transportLabel($('play'), on, 'playIcon', 'Auto play');
    $('readout').hidden = true;
    if (on) {
      if (replaySrc) toggleReplay();
      clearTimeout(verdictTimer);
      takeName = presetName;
      takeVolume = params.volume;
      takeWetness = params.wetness;
      anatomyFrames.length = 0;
      $('export').disabled = $('replay').disabled = true;
      tootStart = performance.now();
      $('status').textContent = 'Playing';
      ensureAudio();
      send({ type: 'on' });
    } else {
      send({ type: 'off' });
      $('status').textContent = 'Settling';
      // A long hold may already have reached the 30-second recording limit.
      if (lastRec && performance.now() - tootStart >= 30000) {
        $('status').textContent = 'Ready';
        $('export').disabled = $('replay').disabled = false;
      }
    }
  }
  function setLive(v) {
    live = Math.min(1.5, Math.max(0.3, v));
    $('liveBar').style.height = Math.round((live - 0.3) / 1.2 * 100) + '%';
    send({ type: 'live', v: live });
  }
  function setLiveClench(v) {
    liveClench = Math.min(1, Math.max(-1, v));
    send({ type: 'clench', v: liveClench });
  }
  function autoToot() {
    setGate(false);
    setLive(1);
    setLiveClench(clenchHeld ? 0.9 : 0);
    send({ type: 'refill' });
    setGate(true);
    scheduleRelease(params.duration * 1000);
  }
  function scheduleRelease(duration) {
    // Start timing at audio unlock, even if the first tap ended before it.
    if (!node) { pendingDuration = duration; return; }
    var remaining = duration - (performance.now() - tootStart);
    if (remaining > 0) releaseTimer = setTimeout(function () { setGate(false); }, remaining);
    else setGate(false);
  }
  function endHold() {
    scheduleRelease(130);
    setLiveClench(clenchHeld ? 0.9 : 0);
  }

  // pointer: hold to toot, vertical position = live pressure
  var tootBtn = $('toot'), padPointer = null;
  function liveFromPointer(e) {
    var r = tootBtn.getBoundingClientRect();
    var frac = (r.bottom - e.clientY) / r.height;
    setLive(0.4 + 1.2 * Math.min(1, Math.max(0, frac)));
    // horizontal drag = clench: right squeezes (try to hold it in), left relaxes
    if (clenchX0 === null) clenchX0 = e.clientX;
    dragClench = (e.clientX - clenchX0) / (r.width / 2) * 0.9;
    setLiveClench(clenchHeld ? 0.9 : dragClench);
  }
  tootBtn.addEventListener('pointerdown', function (e) {
    if (padPointer !== null || e.button !== 0) return;
    e.preventDefault();
    padPointer = e.pointerId;
    setGate(false);
    try { tootBtn.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    clenchX0 = e.clientX;
    liveFromPointer(e);
    setGate(true);
  });
  tootBtn.addEventListener('pointermove', function (e) { if (gate && padPointer === e.pointerId) liveFromPointer(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
    tootBtn.addEventListener(t, function (e) {
      if (padPointer !== e.pointerId) return;
      padPointer = clenchX0 = null; dragClench = 0; endHold();
    });
  });
  tootBtn.addEventListener('click', function (e) { if (e.detail === 0) autoToot(); });

  var spaceDown = false;
  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!spaceDown) { spaceDown = true; setGate(false); setLive(1); setLiveClench(clenchHeld ? 0.9 : 0); setGate(true); }
      return;
    }
    if (e.repeat || (e.target.tagName === 'INPUT' && !spaceDown)) return;
    if (gate && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setLive(live + (e.key === 'ArrowUp' ? 0.1 : -0.1)); return; }
    if (gate && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); setLiveClench(liveClench + (e.key === 'ArrowRight' ? 0.15 : -0.15)); return; }
    if (/^[1-9]$/.test(e.key) && presetNames[+e.key - 1]) { applyPreset(presetNames[+e.key - 1]); autoToot(); }
    else if (e.key === 'r' || e.key === 'R') randomize();
    else if ((e.key === 'e' || e.key === 'E') && !$('export').disabled) exportWav();
  });
  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space' && spaceDown) { e.preventDefault(); spaceDown = false; endHold(); }
  });
  function releaseControls() {
    padPointer = clenchX0 = null;
    dragClench = 0;
    spaceDown = clenchHeld = false;
    clenchBtn.classList.remove('active');
    setLiveClench(0);
    setGate(false);
  }
  window.addEventListener('blur', releaseControls);

  $('play').addEventListener('click', function () { if (gate) setGate(false); else autoToot(); });
  document.querySelectorAll('.preview').forEach(function (b) { b.addEventListener('click', autoToot); });
  $('random').addEventListener('click', randomize);
  $('export').addEventListener('click', exportWav);

  function wavName() {
    var d = new Date();
    var stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-' + ('0' + d.getHours()).slice(-2) + ('0' + d.getMinutes()).slice(-2) + ('0' + d.getSeconds()).slice(-2);
    return 'fart-synth-' + lastRecName.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + stamp + '.wav';
  }
  // phones: hand the WAV to the share sheet when the browser can share files, otherwise download it
  function exportWav() {
    if (!lastRec) return;
    var blob = new Blob([L.encodeWav(lastRec[0], lastRate, lastRec[1])], { type: 'audio/wav' });
    var name = wavName(), file = null;
    try { file = new File([blob], name, { type: 'audio/wav' }); } catch (x) { file = null; }
    if ((isIOS || /Android/.test(navigator.userAgent)) && file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Fart Synth' }).catch(function (err) {
        if (err.name !== 'AbortError') downloadWav(blob, name);
      });
      return;
    }
    downloadWav(blob, name);
  }
  function downloadWav(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  // ---------- visualizer ----------
  var viz = $('viz'), vctx = viz.getContext('2d');
  var scope = $('scope'), sctx = scope.getContext('2d');
  var particles = [], bubblesVis = [], dropsVis = [], splats = [], plugsVis = [];
  var lastPlop = -1;
  var lastBubTotal = -1, lastDropTotal = -1, lastRuptures = -1;
  var LIQ = '140,150,80';   // cartoony olive tint, a darker cousin of the gas green
  var timeData = new Float32Array(2048), freqData = new Float32Array(1024);
  var lastPitchT = 0, pitchHz = 0, frame = 0;

  function lerp(a, b, t) { return a + (b - a) * t; }
  function estimatePitch() {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(timeData);
    var n = timeData.length, r0 = 0, i;
    for (i = 0; i < n; i++) r0 += timeData[i] * timeData[i];
    if (r0 < 1e-4) return 0;
    var sr = ctx.sampleRate, best = 0, bestLag = 0;
    var lo = Math.floor(sr / 700), hi = Math.min(Math.floor(sr / 30), n - 256);
    var rs = new Float32Array(hi + 1);
    for (var lag = lo; lag <= hi; lag += 1) {
      var r = 0;
      for (i = 0; i < n - lag; i += 2) r += timeData[i] * timeData[i + lag];
      rs[lag] = r / (n - lag);
      if (rs[lag] > best) best = rs[lag];
    }
    // first autocorrelation peak close to the maximum = the fundamental, not a multiple of its period
    for (lag = lo + 1; lag < hi; lag++) {
      if (rs[lag] >= 0.85 * best && rs[lag] >= rs[lag - 1] && rs[lag] >= rs[lag + 1]) { bestLag = lag; best = rs[lag]; break; }
    }
    var norm = best / (r0 / n);
    return norm > 0.35 && bestLag ? sr / bestLag : 0;
  }

  function draw() {
    requestAnimationFrame(draw);
    drawScope();
    // Replay the measured motion, including the release and live gestures,
    // against the same audio clock as the recorded samples. The fallback
    // mutates its vis object, so take a snapshot at most once per 16 ms.
    if (replaySrc && anatomyFrames.length) {
      var elapsed = ctx.currentTime - replayStart;
      while (replayIndex + 1 < anatomyFrames.length && anatomyFrames[replayIndex + 1].recordTime <= elapsed) replayIndex++;
      var snapshot = anatomyFrames[replayIndex];
      drawAnatomy(snapshot, snapshot.params);
    } else {
      if (vis.recordTime) {
        var prev = anatomyFrames[anatomyFrames.length - 1];
        if (prev && prev.recordTime > vis.recordTime) { anatomyFrames.length = 0; prev = null; }
        if (!prev || vis.recordTime - prev.recordTime >= 0.016) {
          anatomyFrames.push(Object.assign({}, vis, { params: Object.assign({}, params) }));
        }
      }
      drawAnatomy(vis, params);
    }
  }

  function drawAnatomy(vis, params) {
    frame++;
    var W = viz.width, H = viz.height, c = vctx;
    smooth.x = lerp(smooth.x, vis.x || 0, 0.5);
    smooth.flow = lerp(smooth.flow, vis.flow || 0, 0.3);
    smooth.pressure = lerp(smooth.pressure, vis.pressure || 0, 0.25);
    smooth.level = lerp(smooth.level, vis.level || 0, 0.3);
    smooth.hiss = lerp(smooth.hiss, vis.hiss || 0, 0.2);
    smooth.gas = lerp(smooth.gas, vis.gas != null ? vis.gas : 1, 0.3);
    smooth.x1 = lerp(smooth.x1, vis.x1 || 0, 0.5);
    smooth.x2 = lerp(smooth.x2, vis.x2 || 0, 0.5);
    smooth.clench = lerp(smooth.clench, vis.clench != null ? vis.clench : params.clench, 0.3);
    for (var ti = 0; ti < 4; ti++) smooth.tube[ti] = lerp(smooth.tube[ti], (vis.tube && vis.tube[ti]) || 0, 0.4);
    var muffle = params.muffle, cheek = params.cheek, wet = params.wetness, seat = params.seat;
    smooth.body = lerp(smooth.body || 0, vis.body || 0, 0.3);
    smooth.gap = lerp(smooth.gap == null ? 1 : smooth.gap, vis.cheekGap != null ? vis.cheekGap : 1, 0.6);
    smooth.wetL = lerp(smooth.wetL || 0, vis.wetLevel || 0, 0.2);
    c.clearRect(0, 0, W, H);
    var bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#16131f'); bg.addColorStop(1, '#0c0a12');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    if (muffle === 'bathtub') { c.fillStyle = 'rgba(70,140,200,0.22)'; c.fillRect(0, H * 0.12, W, H); c.strokeStyle = 'rgba(140,200,255,0.5)'; c.beginPath(); for (var wx = 0; wx <= W; wx += 10) c.lineTo(wx, H * 0.12 + Math.sin(wx / 30 + frame / 12) * 4); c.stroke(); }

    // ---- side-profile cutaway of a lower torso (belly on the left, backside on the right) ----
    var pr = smooth.pressure, gasLeft = smooth.gas, clv = smooth.clench;
    var lvl = smooth.level;
    var bulge = cheek * 26 + lvl * 5 * Math.sin(frame / 2.2);       // butt cheek size + resonance pulse
    function bodyPath(b) {
      c.beginPath();
      c.moveTo(205, -10);
      c.bezierCurveTo(172, 60, 150, 170, 172, 258);                  // belly
      c.bezierCurveTo(186, 305, 204, 335, 214, 365);                 // hip crease
      c.bezierCurveTo(224, 405, 228, 445, 230, 480);                 // front of the thigh
      c.lineTo(442, 480);
      c.bezierCurveTo(446, 432, 456, 396, 472, 374);                 // back of the thigh
      c.bezierCurveTo(482, 360, 494, 352, 506, 350);                 // into the cheek crease
      c.bezierCurveTo(586 + b, 352, 642 + b, 282, 622 + b * 0.8, 200); // lower butt cheek
      c.bezierCurveTo(606 + b * 0.5, 128, 548, 118, 522, 90);         // upper butt cheek
      c.bezierCurveTo(502, 62, 506, 22, 516, -10);                    // small of the back
      c.closePath();
    }
    // skin
    var skin = c.createLinearGradient(120, 0, 660, 0);
    skin.addColorStop(0, '#b97e6c'); skin.addColorStop(1, '#d49a84');
    c.fillStyle = skin; bodyPath(bulge); c.fill();
    // shirt hem across the top so it reads as a person
    c.save(); bodyPath(bulge); c.clip();
    c.fillStyle = '#4a5fa8'; c.fillRect(0, -10, W, 34);
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(0, 20, W, 3);
    // cutaway interior (slightly darker tissue)
    c.fillStyle = 'rgba(90,40,50,0.35)';
    c.beginPath(); c.ellipse(370, 228, 175, 150, -0.1, 0, Math.PI * 2); c.fill();
    // faint small-intestine coils in the belly so the cutaway reads as a gut
    c.strokeStyle = 'rgba(255,205,195,0.16)'; c.lineWidth = 7; c.lineCap = 'round';
    for (var ci = 0; ci < 3; ci++) {
      c.beginPath();
      for (var cxp = 0; cxp <= 120; cxp += 4) c.lineTo(222 + cxp, 70 + ci * 34 + Math.sin(cxp / 13 + ci) * 9);
      c.stroke();
    }
    c.lineCap = 'butt';
    // cheek highlight and the fold under the butt cheek
    c.fillStyle = 'rgba(255,225,210,0.16)';
    c.beginPath(); c.ellipse(585 + bulge * 0.6, 225, 26, 48, -0.3, 0, Math.PI * 2); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(120,60,60,0.55)'; c.lineWidth = 2.5;
    var flut = vis.gate || smooth.level > 0.02 ? (1 - Math.max(0, Math.min(1, smooth.gap))) * 5 : 0;   // cheek flutter
    c.beginPath(); c.moveTo(470, 362); c.quadraticCurveTo(520, 344 + flut * Math.sin(frame * 1.7), 575 + bulge * 0.6, 336); c.stroke();
    // outline, with the butt cheek glowing as the cheek cavity resonates
    c.lineWidth = 3; c.strokeStyle = '#f0c2ad'; bodyPath(bulge); c.stroke();
    if (lvl > 0.02) {
      c.save(); bodyPath(bulge); c.clip();
      c.strokeStyle = 'rgba(255,209,102,' + Math.min(0.8, lvl * 1.2) + ')'; c.lineWidth = 10;
      c.beginPath(); c.moveTo(506, 350); c.bezierCurveTo(586 + bulge, 352, 642 + bulge, 282, 622 + bulge * 0.8, 200);
      c.bezierCurveTo(606 + bulge * 0.5, 128, 548, 118, 522, 90); c.stroke();
      c.restore();
    }
    // the cheek crease where the valve sits
    var vX = 512, vY = 343, ang = 0.35;            // exit points backward and slightly down, away from the body
    var dirX = Math.cos(ang), dirY = Math.sin(ang);

    // rectum: a curved soft tube from the gas pocket, back along the tailbone, down to the valve
    var gx = 258, gy = 238;
    var tubePts = [[gx + 22, gy - 8], [330, 196], [405, 168], [468, 186], [492, 250], [vX - dirX * 16, vY - dirY * 16]];
    function spline(pts, n) {
      var out = [];
      for (var k = 0; k < pts.length - 1; k++) {
        var p0 = pts[Math.max(0, k - 1)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(pts.length - 1, k + 2)];
        for (var t = 0; t < 1; t += 1 / n) {
          var t2 = t * t, t3 = t2 * t;
          out.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
        }
      }
      out.push(pts[pts.length - 1]);
      return out;
    }
    // colon coming down from above into the gas pocket (not part of the four modeled sections)
    var up = spline([[250, -12], [242, 70], [236, 150], [gx, gy]], 10);
    c.lineCap = 'round'; c.lineJoin = 'round';
    [['#8a4452', 20], ['#b06a62', 12]].forEach(function (st) {
      c.strokeStyle = st[0]; c.lineWidth = st[1]; c.beginPath();
      up.forEach(function (pt, k) { if (k) c.lineTo(pt[0], pt[1]); else c.moveTo(pt[0], pt[1]); }); c.stroke();
    });
    var path = spline(tubePts, 12), per = Math.ceil(path.length / 4);
    var hue = 125 - pr * 95;
    var tubeR = 7 + 6 * gasLeft;
    var widen = [0.85, 0.95, 1.1, 1.45];          // the rectal ampulla is widest just above the exit
    for (var pass = 0; pass < 3; pass++) {
      for (var si = 0; si < 4; si++) {
        var tv = smooth.tube[si] || 0;
        var rr2 = (tubeR + tv * 7 + Math.sin(frame / 3 + si) * tv * 1.5) * widen[si];
        c.lineCap = 'round'; c.lineJoin = 'round';
        c.strokeStyle = pass === 0 ? '#8a4452' : pass === 1 ? '#c27a78' : 'hsla(' + hue + ',60%,62%,' + (0.25 + 0.5 * tv) + ')';
        c.lineWidth = pass === 0 ? rr2 * 2 + 8 : pass === 1 ? rr2 * 2 : rr2 * 1.3;
        c.beginPath();
        for (var pi = si * per; pi <= Math.min(path.length - 1, (si + 1) * per); pi++) { if (pi === si * per) c.moveTo(path[pi][0], path[pi][1]); else c.lineTo(path[pi][0], path[pi][1]); }
        c.stroke();
      }
    }
    // haustral folds: soft pinches between the sections, so it reads as gut rather than a smooth pipe
    c.strokeStyle = '#8a4452'; c.lineWidth = 3; c.lineCap = 'round';
    for (var hb = 1; hb < 4; hb++) {
      var k0 = Math.min(path.length - 2, hb * per), pA = path[k0], pB = path[k0 + 1];
      var tx = pB[0] - pA[0], ty = pB[1] - pA[1], tl = Math.sqrt(tx * tx + ty * ty) || 1;
      var nx = -ty / tl, ny = tx / tl, hw = (tubeR + 2) * widen[hb];
      c.beginPath(); c.moveTo(pA[0] + nx * hw, pA[1] + ny * hw); c.lineTo(pA[0] + nx * hw * 0.45, pA[1] + ny * hw * 0.45); c.stroke();
      c.beginPath(); c.moveTo(pA[0] - nx * hw, pA[1] - ny * hw); c.lineTo(pA[0] - nx * hw * 0.45, pA[1] - ny * hw * 0.45); c.stroke();
    }
    c.lineCap = 'butt';
    // v4: liquid pooled at the bottom of the rectum, just above the exit; it sloshes and drains
    smooth.liquid = lerp(smooth.liquid || 0, (vis.liquid != null ? vis.liquid : Math.min(1, 40 * wet * (0.3 + params.thickness) / 30)) * (wet > 0.01 ? 1 : 0), 0.2);
    smooth.slosh = lerp(smooth.slosh || 0, vis.slosh || 0, 0.3);
    if (smooth.liquid > 0.02) {
      var nLiq = Math.max(2, Math.round(smooth.liquid * per * 1.3)), endI = path.length - 1, startI = Math.max(0, endI - nLiq);
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = 'rgba(' + LIQ + ',' + (0.35 + 0.35 * params.thickness) + ')';
      c.lineWidth = (tubeR * widen[3]) * 1.7;
      c.beginPath();
      for (var li = startI; li <= endI; li++) { var wob = Math.sin(li * 0.7 + frame / 5) * smooth.slosh * 2.5; if (li === startI) c.moveTo(path[li][0] + wob, path[li][1]); else c.lineTo(path[li][0] + wob, path[li][1]); }
      c.stroke();
      // the pool's surface tilts as it sloshes
      var pS = path[startI], pS2 = path[Math.min(endI, startI + 1)], sx = pS2[0] - pS[0], sy = pS2[1] - pS[1], sL = Math.sqrt(sx * sx + sy * sy) || 1;
      var hw2 = tubeR * widen[3] * 0.85, tilt = smooth.slosh * 0.5;
      c.strokeStyle = 'rgba(235,240,200,0.55)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(pS[0] - sy / sL * hw2 - sx / sL * tilt * hw2, pS[1] + sx / sL * hw2 - sy / sL * tilt * hw2); c.lineTo(pS[0] + sy / sL * hw2 + sx / sL * tilt * hw2, pS[1] - sx / sL * hw2 + sy / sL * tilt * hw2); c.stroke();
      c.lineCap = 'butt';
    }
    // v5: the solid mass, a cartoony rounded blob sitting low in the rectum; pressure moves it toward the exit
    var massOn = (vis.mass || 0) > 0.005 && !vis.plugPassed;
    var plugPx = 7 + 8 * (vis.mass || params.mass || 0);
    smooth.plugS = lerp(smooth.plugS == null ? -1 : smooth.plugS, vis.plugS != null ? vis.plugS : -1, 0.35);
    if (!massOn || smooth.plugS > (vis.plugS || 0) + 0.5) smooth.plugS = vis.plugS != null ? vis.plugS : -1;
    var plugSin = massOn && smooth.plugS > 0 ? Math.sin(Math.PI * Math.min(1, smooth.plugS)) : 0;
    function drawBlob(x, y, rot, rx, ry, alpha, face) {
      c.save(); c.translate(x, y); c.rotate(rot); c.globalAlpha = alpha;
      var gb = c.createRadialGradient(-rx * 0.3, -ry * 0.4, 1, 0, 0, Math.max(rx, ry));
      gb.addColorStop(0, '#b07a4a'); gb.addColorStop(1, '#6e4426');
      c.fillStyle = gb;
      c.beginPath(); c.ellipse(0, ry * 0.15, rx, ry * 0.85, 0, 0, Math.PI * 2); c.fill();           // body
      c.beginPath(); c.ellipse(0, -ry * 0.45, rx * 0.62, ry * 0.5, 0, 0, Math.PI * 2); c.fill();     // soft little top
      c.fillStyle = 'rgba(255,240,220,0.45)'; c.beginPath(); c.ellipse(-rx * 0.35, -ry * 0.25, rx * 0.22, ry * 0.14, -0.5, 0, Math.PI * 2); c.fill();
      if (face) {   // emoji-style dot eyes and a small smile
        c.fillStyle = '#2b1a10';
        c.beginPath(); c.arc(-rx * 0.3, ry * 0.05, Math.max(1, rx * 0.12), 0, Math.PI * 2); c.arc(rx * 0.3, ry * 0.05, Math.max(1, rx * 0.12), 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#2b1a10'; c.lineWidth = Math.max(1, rx * 0.09);
        c.beginPath(); c.arc(0, ry * 0.3, rx * 0.25, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
      }
      c.restore();
    }
    if (massOn && smooth.plugS <= 0) {
      var endP = path.length - 1, fI = endP + smooth.plugS * per * 0.95, i0 = Math.max(0, Math.floor(fI)), i1 = Math.min(endP, i0 + 1), fr = fI - i0;
      var bx = path[i0][0] + (path[i1][0] - path[i0][0]) * fr, by = path[i0][1] + (path[i1][1] - path[i0][1]) * fr;
      var tA = Math.atan2(path[i1][1] - path[Math.max(0, i0 - 1)][1], path[i1][0] - path[Math.max(0, i0 - 1)][0]);
      var wig = vis.plugOb > 0.3 ? Math.sin(frame / 2) * 0.6 : 0;
      drawBlob(bx + wig, by, tA + Math.PI / 2, plugPx, plugPx * 1.25, 1, false);
    }
    // gas pocket: a pouch of the gut holding a cluster of gas bubbles that shrinks as it drains
    var gasFull = Math.sqrt(0.25 + 0.75 * params.gas);
    var gr = (12 + 30 * gasFull * Math.sqrt(Math.max(0.03, gasLeft))) * (1 + pr * 0.1);
    c.save(); c.translate(gx, gy); c.rotate(-0.35);
    c.fillStyle = '#8a4452';
    c.beginPath(); c.ellipse(4, 0, gr * 1.35 + 9, gr * 0.8 + 8, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#c27a78';
    c.beginPath(); c.ellipse(4, 0, gr * 1.35 + 4, gr * 0.8 + 3, 0, 0, Math.PI * 2); c.fill();
    var bub = [[-0.55, 0.1, 0.62], [0.25, -0.2, 0.7], [0.75, 0.25, 0.45], [-0.05, 0.38, 0.4], [-0.9, -0.3, 0.32]];
    bub.forEach(function (bq, bi) {
      var br = gr * bq[2] * (1 + 0.05 * Math.sin(frame / 7 + bi) * (0.3 + pr));
      var bxx = bq[0] * gr, byy = bq[1] * gr * 0.8;
      var bg2 = c.createRadialGradient(bxx - br * 0.3, byy - br * 0.35, 1, bxx, byy, br);
      bg2.addColorStop(0, 'hsl(' + hue + ',80%,74%)'); bg2.addColorStop(1, 'hsl(' + hue + ',55%,42%)');
      c.fillStyle = bg2; c.beginPath(); c.arc(bxx, byy, Math.max(2, br), 0, Math.PI * 2); c.fill();
    });
    c.restore();

    // two-mass sphincter, small and flush with the crease
    c.save(); c.translate(vX, vY); c.rotate(ang);
    var g1 = Math.max(0, smooth.x1) * 11, g2 = Math.max(0, smooth.x2) * 11;
    if (plugSin > 0) { g1 = Math.max(g1, plugSin * plugPx * 1.7); g2 = Math.max(g2, plugSin * plugPx * 1.5); }   // squeezed open around it
    c.strokeStyle = 'rgba(255,' + Math.round(150 - 120 * clv) + ',' + Math.round(150 - 120 * clv) + ',' + (0.45 + 0.5 * clv) + ')';
    c.lineWidth = 2.5 + 4 * clv;
    c.beginPath(); c.ellipse(-6, 0, 15 - 3 * clv, 20 - 5 * clv, 0, 0, Math.PI * 2); c.stroke();
    [[-16, 10, g1, '#d9707f'], [-5, 9, g2, '#ee93a0']].forEach(function (bk) {
      c.fillStyle = bk[3];
      roundRect(c, bk[0], -bk[2] / 2 - 13, bk[1], 13, 4); c.fill();    // upper lip mass
      roundRect(c, bk[0], bk[2] / 2, bk[1], 13, 4); c.fill();          // lower lip mass
      if (wet > 0.05) {   // wet, glistening tissue
        c.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.45 * wet) * (0.75 + 0.25 * Math.sin(frame / 4 + bk[0])) + ')';
        c.beginPath(); c.ellipse(bk[0] + bk[1] * 0.45, -bk[2] / 2 - 4, bk[1] * 0.28, 1.6, 0, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(bk[0] + bk[1] * 0.55, bk[2] / 2 + 4, bk[1] * 0.28, 1.6, 0, 0, Math.PI * 2); c.fill();
      }
    });
    // strands of liquid film stretch across the opening, then snap
    smooth.film = lerp(smooth.film || 0, vis.film || 0, 0.5);
    var gOpen = Math.min(g1, g2);
    if (wet > 0.05 && smooth.film > 0.05 && gOpen > 0.6) {
      var stretch = Math.min(1, gOpen / (4 + 10 * params.thickness));
      c.strokeStyle = 'rgba(225,230,185,' + Math.min(0.85, 0.3 + smooth.film) * (1 - 0.6 * stretch) + ')';
      [-15, -9, -3].forEach(function (sxp, k3) {
        if (k3 === 2 && smooth.film < 0.3) return;
        c.lineWidth = Math.max(0.6, 2.4 * (1 - stretch) * (0.6 + params.thickness));
        var bow = Math.sin(frame / 3 + k3) * 1.5 * stretch;
        c.beginPath(); c.moveTo(sxp, -gOpen / 2); c.quadraticCurveTo(sxp + bow, 0, sxp, gOpen / 2); c.stroke();
      });
    }
    var openPx = Math.min(g1, g2);
    if (smooth.flow > 0.02) {
      c.fillStyle = 'rgba(155,227,127,' + Math.min(1, smooth.flow * 1.5) + ')';
      c.fillRect(-18, -Math.max(1, openPx / 2), 24, Math.max(2, openPx));
    }
    c.restore();
    var outX = vX + dirX * 8, outY = vY + dirY * 8;

    // Keep the labels away from the moving tissue and the exhaust plume.
    c.strokeStyle = '#3a3150'; c.lineWidth = 10; c.beginPath(); c.arc(87, 82, 50, Math.PI, 0); c.stroke();
    c.strokeStyle = '#ffd166'; c.beginPath(); c.arc(87, 82, 50, Math.PI, Math.PI + Math.PI * pr); c.stroke();
    label('Push', 87, 115);
    label(Math.round(pr * 100) + '%', 87, 83, '#ffd166');
    function tag(t, x, y) {
      c.font = '600 27px Space, sans-serif'; var tw = c.measureText(t).width;
      c.fillStyle = 'rgba(16,13,24,0.9)'; roundRect(c, x - tw / 2 - 13, y - 29, tw + 26, 41, 9); c.fill();
      label(t, x, y);
    }
    function leader(x, y, tx, ty) {
      c.strokeStyle = '#e9dcfa'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, y); c.lineTo(tx, ty); c.stroke();
      c.fillStyle = '#fff5ff'; c.beginPath(); c.arc(tx, ty, 4, 0, Math.PI * 2); c.fill();
    }
    leader(163, 229, gx - gr, gy);
    label('Gas pocket', 87, 209);
    var gasColor = gasLeft > 0.2 ? '#b3fa42' : '#ff7b72';
    label(Math.round(vis.gasMl != null ? vis.gasMl : L.gasMl(params.gas)) + ' mL', 87, 245, gasColor);
    c.fillStyle = '#3a3150'; c.fillRect(27, 261, 120, 9);
    c.fillStyle = gasColor; c.fillRect(27, 261, 120 * gasLeft, 9);
    leader(405, 104, 405, 148);
    tag('Rectum', 405, 100);
    leader(389, 395, vX - 14, vY + 3);
    tag('Two-mass sphincter', 257, 412);

    // seat: a seat pan under the cheeks (perched on its edge), vibrating with the body-borne sound
    var seatY = 356, SEATCOL = { wood: ['#8a5a35', '#6b4427'], plastic: ['#cfd8e3', '#9aa7b8'], couch: ['#6f5a9a', '#54447a'], leather: ['#4a2f22', '#33201a'] };
    if (seat && seat !== 'none' && SEATCOL[seat]) {
      var col = SEATCOL[seat], soft = seat === 'couch', shake = smooth.body * (soft ? 1 : 2.5) * Math.sin(frame * 2.3);
      var th = soft ? 34 : seat === 'leather' ? 22 : 14;
      c.fillStyle = col[1];
      c.fillRect(520, seatY + th, 12, H - seatY - th); c.fillRect(W - 70, seatY + th, 12, H - seatY - th);   // legs
      c.fillStyle = col[0];
      roundRect(c, 478, seatY + shake, W - 520, th, soft ? 14 : seat === 'leather' ? 9 : 3); c.fill();
      if (seat === 'wood') { c.strokeStyle = 'rgba(40,20,10,0.35)'; c.lineWidth = 1; for (var gl = 0; gl < 3; gl++) { c.beginPath(); c.moveTo(490, seatY + 4 + gl * 4 + shake); c.lineTo(W - 50, seatY + 3 + gl * 4 + shake); c.stroke(); } }
      if (seat === 'leather') { c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(500, seatY + 4 + shake, W - 570, 3); }
      if (soft) { c.strokeStyle = 'rgba(255,255,255,0.15)'; c.lineWidth = 2; c.beginPath(); c.moveTo(620, seatY + 4); c.lineTo(620, seatY + th - 4); c.stroke(); }
      // the seat is a sounding board: rings spread along it when the body thumps
      if (smooth.body > 0.03) {
        c.strokeStyle = 'rgba(255,209,102,' + Math.min(0.6, smooth.body) + ')'; c.lineWidth = 2;
        for (var rg = 0; rg < 3; rg++) { var rr3 = 20 + ((frame * 2 + rg * 25) % 75); c.beginPath(); c.ellipse(560, seatY + th / 2, rr3 * 1.6, rr3 * 0.25, 0, Math.PI, Math.PI * 2); c.globalAlpha = 1 - rr3 / 95; c.stroke(); c.globalAlpha = 1; }
      }
      tag(L.SEATS[seat].label, 694, seatY + th + 34);
    } else if (smooth.body > 0.05) {
      // body-borne thump: faint rings in the pelvis
      c.strokeStyle = 'rgba(255,209,102,' + Math.min(0.35, smooth.body * 0.6) + ')'; c.lineWidth = 2;
      for (var rg2 = 0; rg2 < 2; rg2++) { var rr4 = 30 + ((frame * 1.5 + rg2 * 30) % 60); c.beginPath(); c.arc(430, 300, rr4, 0, Math.PI * 2); c.stroke(); }
    }
    // v4: splats on whatever surface catches the droplets (seat, floor, blanket); they fade over a few seconds
    var nowMs = performance.now(), floorLine = H - 16, hasSeat = seat && seat !== 'none';
    var seatTh = hasSeat ? (seat === 'couch' ? 34 : seat === 'leather' ? 22 : 14) : 0;
    if (!hasSeat && muffle !== 'bathtub') { c.strokeStyle = 'rgba(156,149,179,0.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(452, floorLine); c.lineTo(W, floorLine); c.stroke(); }
    for (var sp2 = splats.length - 1; sp2 >= 0; sp2--) {
      var sq2 = splats[sp2], age = (nowMs - sq2.t) / 1000, life = sq2.soak ? 2.2 : 4.5;
      if (age > life) { splats.splice(sp2, 1); continue; }
      var al = 0.55 * (1 - age / life) * (sq2.soak ? 0.5 : 1);
      c.fillStyle = 'rgba(' + LIQ + ',' + al + ')';
      if (sq2.vert) { c.beginPath(); c.ellipse(sq2.x, sq2.y, sq2.r * 0.4, sq2.r, 0, 0, Math.PI * 2); c.fill(); }
      else {
        c.beginPath(); c.ellipse(sq2.x, sq2.y, sq2.r * (1 + Math.min(1, age * 2) * 0.3), sq2.r * 0.32, 0, 0, Math.PI * 2); c.fill();
        for (var sd = 0; sd < sq2.dots.length; sd++) { c.beginPath(); c.arc(sq2.x + sq2.dots[sd][0], sq2.y + sq2.dots[sd][1] * 0.3, sq2.dots[sd][2], 0, Math.PI * 2); c.fill(); }
        c.fillStyle = 'rgba(255,255,240,' + al * 0.6 + ')'; c.beginPath(); c.ellipse(sq2.x - sq2.r * 0.3, sq2.y - 1, sq2.r * 0.25, 1, 0, 0, Math.PI * 2); c.fill();
      }
      // drips run down the face of the seat
      if (sq2.drip > 0) {
        var dl = Math.min(sq2.drip, age * 22);
        c.strokeStyle = 'rgba(' + LIQ + ',' + al + ')'; c.lineWidth = 2.5; c.lineCap = 'round';
        c.beginPath(); c.moveTo(sq2.x, sq2.y); c.lineTo(sq2.x, sq2.y + dl); c.stroke();
        c.fillStyle = 'rgba(' + LIQ + ',' + al + ')'; c.beginPath(); c.arc(sq2.x, sq2.y + dl, 2.6, 0, Math.PI * 2); c.fill();
        c.lineCap = 'butt';
      }
    }

    if (muffle === 'blanket') {
      c.fillStyle = 'rgba(120,90,180,0.8)'; c.beginPath(); c.moveTo(W - 180, 0);
      for (var by = 0; by <= H; by += 10) c.lineTo(W - 180 + Math.sin(by / 25 + frame / 20) * 10, by);
      c.lineTo(W, H); c.lineTo(W, 0); c.fill();
    }
    if (muffle !== 'none') tag(muffle === 'bathtub' ? 'Bathtub' : 'Blanket', 792, 304);
    leader(700, 193, 600 + bulge * 0.5, 229);
    tag('Cheek cavity', 776, 191);

    // listener and room indicator (top right): a tiny top-down map with the listener's position
    var cxI = W - 60, cyI = 70, rI = 34;
    c.fillStyle = 'rgba(16,13,24,0.72)'; roundRect(c, W - 210, 20, 196, 104, 10); c.fill();
    c.strokeStyle = 'rgba(156,149,179,' + (0.35 + smooth.wetL * 0.6) + ')'; c.lineWidth = 1 + smooth.wetL * 3;
    c.beginPath(); c.arc(cxI, cyI, rI, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#d49a84'; c.beginPath(); c.arc(cxI, cyI, 6, 0, Math.PI * 2); c.fill();              // you (top-down)
    c.fillStyle = '#9be37f'; c.beginPath(); c.moveTo(cxI + 6, cyI); c.lineTo(cxI + 12, cyI - 3); c.lineTo(cxI + 12, cyI + 3); c.fill();   // backward-facing vent
    var aR = (params.angle || 0) * Math.PI / 180, dR = Math.min(1, (params.distance || 1) / 8) * (rI - 6) + 6;
    var lx = cxI + Math.cos(aR) * dR, ly = cyI + Math.sin(aR) * dR;
    c.fillStyle = '#ffd166'; c.beginPath(); c.arc(lx, ly, 4, 0, Math.PI * 2); c.fill();               // the listener
    vctx.fillStyle = '#c9c2dd'; vctx.font = '600 20px Space, sans-serif'; vctx.textAlign = 'left';
    var roomName = { dry: 'Outdoors', bathroom: 'Bathroom', bedroom: 'Bedroom', car: 'Car', office: 'Office' }[params.room];
    vctx.fillText(roomName, W - 202, 48);
    vctx.fillText(params.distance.toFixed(1) + ' m', W - 202, 76);
    vctx.fillText(params.angle + '°', W - 202, 104);

    // exhaust plume: puffs leave backward and away from the body
    var emit = Math.round(smooth.flow * 6 + smooth.hiss * 4);
    for (var e = 0; e < emit; e++) {
      if (particles.length > 400) break;
      var sp = 1.5 + Math.random() * 5 * (0.3 + smooth.flow);
      particles.push({ x: outX, y: outY, vx: dirX * sp + Math.random() * 0.8, vy: dirY * sp + (Math.random() - 0.5) * 3, r: 3 + Math.random() * 7, life: 1, hiss: smooth.hiss > smooth.flow });
    }
    var wall = muffle === 'blanket' ? W - 180 : W + 50, floorY = seat && seat !== 'none' ? seatY - 3 : H + 50;
    for (var p = particles.length - 1; p >= 0; p--) {
      var q = particles[p];
      q.x += q.vx; q.y += q.vy; q.vx *= 0.95; q.vy *= 0.97; q.r += 0.45; q.life -= 0.017;
      if (q.x > wall) { q.x = wall; q.vx = -q.vx * 0.2; q.vy *= 1.6; }
      if (q.y > floorY) { q.y = floorY; q.vy = -Math.abs(q.vy) * 0.25; q.vx = Math.abs(q.vx) * 1.3 + 0.5; }   // squeezed out along the seat
      if (muffle === 'bathtub') q.vy -= 0.06; else q.vy -= 0.025;   // warm gas drifts up and away
      if (q.life <= 0) { particles.splice(p, 1); continue; }
      c.fillStyle = q.hiss ? 'rgba(190,220,120,' + (q.life * 0.25) + ')' : 'rgba(155,227,127,' + (q.life * 0.26) + ')';
      c.beginPath(); c.arc(q.x, q.y, q.r, 0, Math.PI * 2); c.fill();
    }
    // v4 bubbles: each new engine bubble swells at the exit, then pops (or, in the bath, floats up)
    var bubT = vis.bubTotal || 0;
    if (lastBubTotal < 0 || bubT < lastBubTotal) lastBubTotal = bubT;
    var newB = Math.min(6, bubT - lastBubTotal); lastBubTotal = bubT;
    for (var nbI = 0; nbI < newB && bubblesVis.length < 90; nbI++) {
      var rpx = Math.min(muffle === 'bathtub' ? 18 : 14, Math.max(2, (vis.bubR || 0.001) * 1000 * (2 + Math.random() * 1.5)));
      bubblesVis.push({ x: outX + 4 + Math.random() * 14, y: outY + (Math.random() - 0.4) * 12, r: 0.5, rmax: rpx, age: 0, pop: muffle === 'bathtub' ? (rpx < 6 && Math.random() < 0.3) : Math.random() < 0.75, popAge: -1, vy: -(0.5 + Math.random() * 1.5) });
    }
    for (var bI = bubblesVis.length - 1; bI >= 0; bI--) {
      var bb = bubblesVis[bI];
      bb.age++;
      if (bb.popAge >= 0) {   // popping: a little burst of lines
        bb.popAge++;
        c.strokeStyle = 'rgba(200,235,255,' + (1 - bb.popAge / 6) + ')'; c.lineWidth = 1.5;
        for (var pl = 0; pl < 6; pl++) { var pa = pl * Math.PI / 3, r1 = bb.r * (0.8 + bb.popAge * 0.25), r2 = r1 + 4; c.beginPath(); c.moveTo(bb.x + Math.cos(pa) * r1, bb.y + Math.sin(pa) * r1); c.lineTo(bb.x + Math.cos(pa) * r2, bb.y + Math.sin(pa) * r2); c.stroke(); }
        if (bb.popAge > 6) bubblesVis.splice(bI, 1);
        continue;
      }
      if (bb.r < bb.rmax) bb.r += Math.max(0.4, bb.rmax / 8);                    // swelling at the exit
      else if (bb.pop && bb.age > 10 + bb.rmax) { bb.popAge = 0; continue; }
      else { bb.y += bb.vy; bb.x += Math.sin((bb.y + frame) / 10) * 0.6 + 0.4; }  // detached: drifts up
      if (bb.y < (muffle === 'bathtub' ? H * 0.12 : outY - 160) || bb.age > 240) { bubblesVis.splice(bI, 1); continue; }
      c.fillStyle = 'rgba(' + LIQ + ',0.12)'; c.beginPath(); c.arc(bb.x, bb.y, bb.r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(170,220,255,0.8)'; c.lineWidth = 1.5; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.arc(bb.x - bb.r * 0.35, bb.y - bb.r * 0.35, Math.max(0.8, bb.r * 0.18), 0, Math.PI * 2); c.fill();
    }
    // droplets: thrown out with the jet, pulled down by gravity, slowed by drag; they splat where they land
    var dropT = vis.dropTotal || 0, rup = vis.ruptures || 0;
    if (lastDropTotal < 0 || dropT < lastDropTotal) lastDropTotal = dropT;
    if (lastRuptures < 0 || rup < lastRuptures) lastRuptures = rup;
    var newD = muffle === 'bathtub' ? 0 : Math.min(8, dropT - lastDropTotal), snaps = muffle === 'bathtub' ? 0 : Math.min(2, rup - lastRuptures);
    lastDropTotal = dropT; lastRuptures = rup;
    for (var nd = 0; nd < newD + snaps && dropsVis.length < 160; nd++) {
      var spd = nd < newD ? 3 + Math.random() * 6 : 1 + Math.random() * 1.5, spr = (Math.random() - 0.5) * 0.8;
      dropsVis.push({ x: outX + 4, y: outY, vx: Math.cos(ang + spr) * spd, vy: Math.sin(ang + spr) * spd - Math.random() * 1.5, r: 1.3 + Math.random() * (1 + 2 * params.thickness) });
    }
    for (var dI = dropsVis.length - 1; dI >= 0; dI--) {
      var dq = dropsVis[dI];
      dq.vy += 0.28; dq.vx *= 0.985; dq.vy *= 0.985; dq.x += dq.vx; dq.y += dq.vy;
      var hit = null;
      if (hasSeat && dq.y >= seatY && dq.x > 478 && dq.x < W - 42) hit = { x: dq.x, y: seatY + 1, vert: false, drip: Math.random() < 0.35 ? seatTh + 8 + Math.random() * 30 : 0 };
      else if (muffle === 'blanket' && dq.x >= W - 180) hit = { x: W - 178 + Math.random() * 6, y: dq.y, vert: true, soak: true, drip: 0 };
      else if (!hasSeat && dq.y >= floorLine) hit = { x: dq.x, y: floorLine, vert: false, drip: 0 };
      if (hit || dq.x > W + 10 || dq.y > H + 10) {
        if (hit && splats.length < 70) { hit.t = performance.now(); hit.r = dq.r * (2 + Math.random() * 1.5); hit.dots = []; for (var dd = 0; dd < 3; dd++) hit.dots.push([(Math.random() - 0.5) * hit.r * 4, (Math.random() - 0.5) * 4, 0.8 + Math.random() * 1.2]); splats.push(hit); }
        dropsVis.splice(dI, 1); continue;
      }
      c.fillStyle = 'rgba(' + LIQ + ',0.75)'; c.beginPath(); c.arc(dq.x, dq.y, dq.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,240,0.6)'; c.beginPath(); c.arc(dq.x - dq.r * 0.3, dq.y - dq.r * 0.3, dq.r * 0.35, 0, Math.PI * 2); c.fill();
    }
    // v5 blobs are drawn over the plume so they stay visible: in the opening, then falling and landing
    if (massOn && smooth.plugS > 0) {
      c.save(); c.translate(vX, vY); c.rotate(ang);
      drawBlob(-16 + 24 * Math.min(1, smooth.plugS), 0, Math.PI / 2, plugPx * (1 - 0.25 * plugSin), plugPx * (1.25 + 0.35 * plugSin), 1, false);
      c.restore();
    }
    // v5: once through, the blob drops, bounces or squishes on the surface, sits a moment and fades like the splats
    var plopT = vis.plopTotal || 0;
    if (lastPlop < 0 || plopT < lastPlop) lastPlop = plopT;
    if (plopT > lastPlop && plugsVis.length < 6) {
      var oX = vX + dirX * 10, oY = vY + dirY * 10;
      plugsVis.push({ x: oX, y: oY, vx: dirX * 1.6, vy: dirY * 1.2, r: plugPx, land: -1, sq: 0, bounced: false, sink: false });
    }
    lastPlop = plopT;
    for (var pv = plugsVis.length - 1; pv >= 0; pv--) {
      var pb = plugsVis[pv], alp = 1;
      if (pb.land < 0) {
        pb.vy += pb.sink ? 0.02 : 0.32; pb.vx *= 0.99; pb.x += pb.vx; pb.y += pb.vy;
        var ground = null;
        if (muffle === 'bathtub') { if (!pb.sink && pb.y > vY + 20) { pb.sink = true; pb.vy = 0.4; pb.vx *= 0.3; } if (pb.sink && pb.y > H - 20) ground = H - 20; }
        else if (muffle === 'blanket' && pb.x + pb.r >= W - 180) { pb.x = W - 180 - pb.r; pb.vx = 0; if (pb.y > H - 20) ground = H - 20; }
        else if (hasSeat && pb.x > 478 && pb.x < W - 42) ground = seatY;
        else ground = floorLine;
        if (ground !== null && pb.y + pb.r * 0.9 >= ground) {
          pb.y = ground - pb.r * 0.9;
          var soft2 = muffle === 'blanket' || seat === 'couch' || muffle === 'bathtub';
          if (!pb.bounced && !soft2 && pb.vy > 1.5) { pb.vy = -pb.vy * 0.3; pb.bounced = true; pb.sq = 0.45; }   // a small bounce
          else { pb.land = nowMs; pb.vx = 0; pb.vy = 0; pb.sq = soft2 ? 0.5 : 0.35; }                        // squish and stay
        }
      } else {
        var lage = (nowMs - pb.land) / 1000;
        if (lage > 3.5) { plugsVis.splice(pv, 1); continue; }
        alp = lage < 2 ? 1 : 1 - (lage - 2) / 1.5;
      }
      pb.sq *= 0.9;
      drawBlob(pb.x, pb.y, 0, pb.r * (1 + pb.sq), pb.r * 1.2 * (1 - pb.sq * 0.6), Math.max(0, alp) * (pb.sink ? 0.75 : 1), true);
      if (pb.land >= 0 && (nowMs - pb.land) < 250 && muffle !== 'bathtub') {   // little impact puffs
        c.strokeStyle = 'rgba(255,230,190,' + (1 - (nowMs - pb.land) / 250) * 0.7 + ')'; c.lineWidth = 1.5;
        for (var ip = -1; ip <= 1; ip += 2) { c.beginPath(); c.moveTo(pb.x + ip * pb.r * 1.3, pb.y + pb.r * 0.6); c.lineTo(pb.x + ip * pb.r * 2.1, pb.y + pb.r * 0.1); c.stroke(); }
      }
    }

    // stink lines for breathy hiss
    if (smooth.hiss > 0.05) {
      c.strokeStyle = 'rgba(190,220,120,' + Math.min(0.7, smooth.hiss) + ')'; c.lineWidth = 3;
      for (var s2 = 0; s2 < 3; s2++) {
        c.beginPath();
        for (var yy = 0; yy < 90; yy += 5) c.lineTo(outX + 50 + s2 * 34 + Math.sin(yy / 10 + frame / 6 + s2) * 8, outY - 10 - yy);
        c.stroke();
      }
    }
    if (frame - lastPitchT > 6) {
      lastPitchT = frame;
      pitchHz = (gate || replaySrc || vis.tail) ? estimatePitch() : 0;
      $('pitch').textContent = pitchHz ? Math.round(pitchHz) + ' Hz' : '—';
      $('opening').textContent = fmt('opening', smooth.x);
      $('clenching').textContent = fmt('clench', clv);
    }
  }
  function label(t, x, y, color) { vctx.fillStyle = color || '#eee6ff'; vctx.font = '600 27px Space, sans-serif'; vctx.textAlign = 'center'; vctx.fillText(t, x, y); }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function drawScope() {
    var W = scope.width, H = scope.height, c = sctx;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#526737';
    c.fillRect(0, H / 2 - 1, W, 2);
    var sounding = analyser && (gate || replaySrc || vis.level > 0.008);
    var i;
    c.fillStyle = '#b3fa42';
    if (!sounding) {
      // A control-driven envelope sketch, replaced by real samples on playback.
      for (i = 0; i < W; i += 8) {
        var x = i / W;
        var flutter = Math.abs(Math.sin(i * 7.317 + params.wetness * 35) * Math.cos(i * 2.7));
        var pulse = Math.sin(x * (6 + params.duration * 2) + params.tightness * 4);
        var h = 1 + 37 * (0.3 + 0.7 * params.pressure) * Math.sin(Math.PI * x) *
          (0.22 + 0.78 * pulse * pulse) * (0.35 + 0.9 * flutter);
        c.fillRect(i, H / 2 - h, 5, h * 2);
      }
      return;
    }
    analyser.getFloatTimeDomainData(timeData);
    var width = W / 2;
    c.strokeStyle = '#b3fa42'; c.lineWidth = 3; c.beginPath();
    for (i = 0; i < timeData.length; i += 2) {
      var sample = timeData[i];
      c.lineTo(i / timeData.length * width, H / 2 - sample * H * 1.5);
    }
    c.stroke();
    analyser.getFloatFrequencyData(freqData);
    c.fillStyle = '#ffc66c';
    for (var px = 0; px < width; px += 6) {
      var f = 30 * Math.pow(5000 / 30, px / width);
      var bin = Math.min(freqData.length - 1, Math.round(f * analyser.fftSize / ctx.sampleRate));
      var bar = (Math.max(-110, freqData[bin]) + 110) / 100 * H;
      c.fillRect(width + px, H - bar, 4, bar);
    }
  }

  // ---------- touch extras (mobile) ----------
  // press-and-hold Clench: squeeze to try to hold it in (works with or without the toot held; multi-touch friendly)
  var clenchBtn = $('clenchBtn');
  clenchBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { clenchBtn.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    clenchHeld = true; clenchBtn.classList.add('active');
    setLiveClench(0.9);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
    clenchBtn.addEventListener(t, function () {
      if (!clenchHeld) return;
      clenchHeld = false; clenchBtn.classList.remove('active');
      setLiveClench(gate && clenchX0 !== null ? dragClench : 0);
    });
  });
  // Only the performance pads capture touches; the page remains zoomable.
  [tootBtn, clenchBtn, viz].forEach(function (el) { el.addEventListener('contextmenu', function (e) { e.preventDefault(); }); });

  // record / play: every toot is captured automatically; this plays the last one back (tap again to stop)
  var replaySrc = null;
  function setReplayLabel() {
    transportLabel($('replay'), !!replaySrc, 'again', 'Replay');
    $('status').textContent = replaySrc ? 'Replay' : 'Ready';
    $('soundName').textContent = shortName(replaySrc ? lastRecName : presetName);
    $('seconds').textContent = fmt('duration', replaySrc ? lastRec[0].length / lastRate : params.duration);
    $('readout').hidden = true;
  }
  function toggleReplay() {
    if (replaySrc) { try { replaySrc.stop(); } catch (x) { /* ignore */ } replaySrc = null; setReplayLabel(); return; }
    if (!lastRec || !ctx) return;
    var buf = ctx.createBuffer(2, lastRec[0].length, lastRate);
    buf.getChannelData(0).set(lastRec[0]); buf.getChannelData(1).set(lastRec[1]);
    var src = ctx.createBufferSource();
    replayGain = ctx.createGain();
    replayGain.gain.value = params.volume / (lastVolume || 1);
    src.buffer = buf; src.connect(replayGain); replayGain.connect(analyser);
    src.onended = function () { if (replaySrc === src) { replaySrc = null; setReplayLabel(); } };
    replayIndex = 0; replayStart = ctx.currentTime;
    src.start(replayStart); replaySrc = src; replays++; setReplayLabel();
  }
  var replays = 0;
  $('replay').addEventListener('click', toggleReplay);

  // quality chip: Auto -> High -> Medium -> Lite -> Auto
  $('quality').addEventListener('click', function () {
    if (qualityAuto) { qualityAuto = false; qualityLevel = 2; }
    else if (qualityLevel > 0) qualityLevel--;
    else { qualityAuto = true; qualityLevel = 2; }
    send(qualityAuto ? { type: 'quality', auto: true } : { type: 'quality', auto: false, level: qualityLevel });
    showQuality();
  });
  showQuality();
  updateSoundHint();

  // offline: cache everything after the first visit (http/https only; relative so it works under /repo/)
  var swState = 'none';
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    swState = 'registering';
    navigator.serviceWorker.register('./sw.js').then(function () { swState = 'registered'; }, function (err) { swState = 'failed'; console.warn('Service worker not registered:', err); });
  }

  // test hooks (read-only state for automated checks)
  window.FartSynthApp = {
    mode: function () { return mode; },
    lastRecordingLength: function () { return lastRec ? lastRec[0].length : 0; },
    lastRecordingChannels: function () { return lastRec ? lastRec.length : 0; },
    splats: function () { return splats.length; },
    drops: function () { return dropsVis.length; },
    visBubbles: function () { return bubblesVis.length; },
    plugs: function () { return plugsVis.length; },
    plugsLanded: function () { return plugsVis.filter(function (q) { return q.land >= 0; }).length; },
    lastRecordingStereoDiff: function () { if (!lastRec) return 0; var d = 0; for (var i = 0; i < lastRec[0].length; i++) d += Math.abs(lastRec[0][i] - lastRec[1][i]); return d / lastRec[0].length; },
    params: function () { return Object.assign({}, params); },
    vis: function () { return Object.assign({}, vis); },
    sampleRate: function () { return ctx ? ctx.sampleRate : 0; },
    audioTime: function () { return ctx ? ctx.currentTime : 0; },
    blocks: function () { return blocks; },
    liveClench: function () { return liveClench; },
    version: function () { return L.VERSION; },
    quality: function () { return { level: qualityLevel, auto: qualityAuto, load: lastLoad, via: workletVia }; },
    simulateLoad: function (v) { send({ type: 'fakeLoad', v: v }); },
    sessionMode: function () { return sessionMode; },
    silentPlaying: function () { return !!(silentEl && !silentEl.paused); },
    ctxState: function () { return ctx ? ctx.state : 'none'; },
    clenchHeld: function () { return clenchHeld; },
    gate: function () { return gate; },
    live: function () { return live; },
    replays: function () { return replays; },
    replaying: function () { return !!replaySrc; },
    swState: function () { return swState; },
    unlockTaps: function () { return unlockTaps; },
    hasRunner: function () { return !!runner; }
  };

  applyPreset('Natural');
  setLive(1);
  requestAnimationFrame(draw);
})();
