const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Biquad, FartEngine, PRESETS, renderToot, encodeWav } = require('../engine.js');

function rms(samples) {
  return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
}

test('each preset produces bounded, audible output and a finite recording', () => {
  for (const [name, params] of Object.entries(PRESETS)) {
    const { samples, engine } = renderToot(params, 44100, 57, {
      tail: 1.6,
      onBlock(e) { e.reset = () => assert.fail(`${name}: nonfinite state`); }
    });
    assert.ok(samples.every(x => Math.abs(x) < 0.9), name);
    assert.ok(rms(samples) > 0.002, name);
    assert.equal(engine.recDone, true, name);
    assert.ok(engine.recLen > params.duration * engine.fs, name);
  }
});

test('wet releases sputter after the gate closes; dry ones do not', () => {
  for (const wetness of [0, 1]) {
    const e = new FartEngine(22050, 43);
    e.setParams({ ...PRESETS.Mudslide, wetness });
    const block = new Float32Array(11025);
    e.noteOn();
    e.process(block, block.length);
    const before = e.bubTotal;
    e.noteOff();
    assert.equal(e.tailLeft > 0, !!wetness);
    e.process(block, block.length);
    assert.equal(e.bubTotal > before, !!wetness);
    if (wetness) assert.ok(rms(block.subarray(3000)) > 0.002);
    e.noteOn();
    assert.equal(e.tailLeft, 0);
  }
});

test('seeded flutter is independent of block size, but changes with the seed', () => {
  function phrase(seed, blockSize) {
    const e = new FartEngine(48000, seed);
    e.setParams(PRESETS.Mudslide);
    e.noteOn();
    const audio = new Float32Array(16384);
    for (let i = 0; i < audio.length; i += blockSize) e.process(audio.subarray(i), blockSize);
    return audio;
  }
  const a = phrase(41, 128);
  assert.deepEqual(a, phrase(41, 1024));
  assert.notDeepEqual(a, phrase(42, 128));
});

test('folds require airflow and flutter irregularly, faster at higher flow', () => {
  function intervals(flow) {
    const e = new FartEngine(48000, 27);
    e.setParams({ ...PRESETS.Natural, wetness: 0 });
    e.Pp = 1800;
    e.Uo = flow;
    let last = 0;
    const periods = [];
    for (let i = 0; i < e.fs; i++) {
      const age = e.flapAge;
      const sample = e.flutterSample(0);
      if (!flow) assert.equal(sample, 0);
      if (e.flapAge < age) {
        if (last) periods.push(i - last);
        last = i;
      }
    }
    return periods;
  }
  assert.deepEqual(intervals(0), []);
  const slow = intervals(0.00008), fast = intervals(0.0004);
  assert.ok(slow.length > 10 && fast.length > slow.length * 1.5);
  assert.ok(new Set(fast).size > 10);
});

test('the low presets retain a midrange flap on small speakers', () => {
  for (const name of ['Natural', 'Blowout', 'Mudslide']) {
    const { samples } = renderToot(PRESETS[name], 48000, 19, { tail: 0 });
    // A bass-only drone largely disappears through this high-pass.
    const hp = new Biquad().set('hp', 180, 0.707, 48000);
    assert.ok(rms(samples.map(x => hp.run(x))) > 0.45 * rms(samples), name);
  }
});

test('the saved stereo WAV contains the live output, including the room tail', () => {
  const { left, right, engine } = renderToot({ ...PRESETS.Blowout, room: 'bathroom', angle: 70 }, 48000, 29, { tail: 2 });
  const [l, r] = engine.takeRecording();
  assert.deepEqual(l, left.subarray(0, l.length));
  assert.deepEqual(r, right.subarray(0, r.length));
  assert.notDeepEqual(l, r);
  const wav = new DataView(encodeWav(l, engine.fs, r));
  assert.equal(wav.getUint16(22, true), 2);
  assert.equal(wav.getUint32(24, true), 48000);
  assert.equal(wav.getUint32(40, true), l.length * 4);
});
