/* Fart Synth engine. Physics-based, no samples. Shared by browser and Node. */
(function (root) {
'use strict';
function createFartLib() {
  'use strict';
  var RHO = 1.2, C = 343, TWO_PI = Math.PI * 2;

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function Biquad() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  Biquad.prototype.set = function (type, f, q, fs, gainDb) {
    f = Math.min(Math.max(f, 10), fs * 0.45);
    var w = TWO_PI * f / fs, cw = Math.cos(w), sw = Math.sin(w), al = sw / (2 * q);
    var b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else { // peaking
      var A = Math.pow(10, (gainDb || 0) / 40);
      b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  };
  Biquad.prototype.run = function (x) {
    var y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    if (Math.abs(this.z1) < 1e-20) this.z1 = 0;
    if (Math.abs(this.z2) < 1e-20) this.z2 = 0;
    return y;
  };


  var VERSION = '6.1';
  var DEFAULTS = {
    pressure: 0.55, tightness: 0.45, clench: 0.3, gas: 0.5, wetness: 0.15, thickness: 0.3, cheek: 0.5, duration: 1.4,
    sputter: 0.15, breathiness: 0.15, flab: 0.5, muffle: 'none', volume: 0.5,
    rhythm: 0, wobble: 0.25, deflate: 0,
    // v3: body-borne sound, cheek flutter, gut rumble
    thump: 0.5, squeeze: 0.25, rumble: 0.2,
    // v5: a small soft solid plug near the valve (0 = none)
    mass: 0,
    // v3 environment and listener (not changed by presets)
    seat: 'none', room: 'dry', mix: 0.35, distance: 1.0, angle: 0
  };
  // keys that describe where you are and who is listening; presets and Randomize leave them alone
  var ENV_KEYS = ['volume', 'seat', 'room', 'mix', 'distance', 'angle'];

  // Seats: plate/cushion modes [Hz, Q, gain], airborne path past the seat [lowpass Hz, gain],
  // how well body vibration couples into the seat (sounding-board gain), and the cheek-seal leak.
  var SEATS = {
    none: null,
    wood: { label: 'Wooden chair', modes: [[105, 9, 1], [238, 11, 0.7], [470, 14, 0.45], [830, 16, 0.25]], air: [1900, 0.8], body: 1.0, airDrive: 0.8, leak: 2.5e-6 },
    plastic: { label: 'Plastic chair', modes: [[150, 6, 1], [345, 8, 0.8], [760, 10, 0.5], [1400, 12, 0.3]], air: [2600, 0.85], body: 0.9, airDrive: 1.0, leak: 2e-6 },
    couch: { label: 'Couch cushion', modes: [[58, 1.4, 1], [135, 1.8, 0.55]], air: [650, 0.55], body: 0.8, airDrive: 0.3, leak: 9e-6 },
    leather: { label: 'Leather seat', modes: [[118, 4, 1], [275, 5, 0.6], [395, 14, 0.6]], air: [1500, 0.75], body: 0.9, airDrive: 1.0, leak: 1.5e-6 }
  };
  // Rooms: early reflections [left ms, right ms, gain], RT60 (s), damping lowpass (Hz),
  // feedback delay network line lengths (ms) and wet level.
  var ROOMS = {
    dry: null,
    bathroom: { label: 'Small tiled bathroom', er: [[3.1, 3.7, 0.7], [5.7, 6.4, 0.55], [8.9, 9.8, 0.45], [12.3, 13.6, 0.35], [16.0, 17.2, 0.25]], rt: 1.0, damp: 7000, lens: [11.3, 13.7, 16.1, 19.9], wet: 0.9 },
    bedroom: { label: 'Bedroom', er: [[4.5, 5.2, 0.4], [9.0, 10.1, 0.3], [14.0, 15.5, 0.22], [21.0, 23.0, 0.15]], rt: 0.4, damp: 2500, lens: [17.1, 21.3, 26.2, 31.1], wet: 0.7 },
    car: { label: 'Car', er: [[1.5, 1.8, 0.6], [2.6, 3.0, 0.45], [3.9, 4.4, 0.35], [5.1, 5.8, 0.25]], rt: 0.13, damp: 1800, lens: [5.3, 6.7, 7.9, 9.1], wet: 0.6 },
    office: { label: 'Office / open room', er: [[7.0, 8.0, 0.35], [13.0, 14.5, 0.28], [19.0, 21.0, 0.2], [28.0, 31.0, 0.15]], rt: 0.7, damp: 3500, lens: [23.3, 29.1, 37.3, 43.7], wet: 0.8 }
  };

  // Presets describe the source; the listener and room stay put.
  var PRESETS = {
    'Natural':           { pressure: 0.71, tightness: 0.27, clench: 0.19, gas: 0.66, wetness: 0.38, thickness: 0.51, cheek: 0.62, duration: 1.0, sputter: 0.17, breathiness: 0.11, flab: 0.71, wobble: 0.46, rhythm: 0, deflate: 0.43, muffle: 'none', thump: 0.72, squeeze: 0.37, rumble: 0.28, mass: 0 },
    'Squeaker':          { pressure: 0.64, tightness: 0.74, clench: 0.25, gas: 0.50, wetness: 0.0, thickness: 0.3, cheek: 0.15, duration: 1.1, sputter: 0.05, breathiness: 0.12, flab: 0.2, wobble: 0.55, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.35, squeeze: 0.15, rumble: 0.1, mass: 0 },
    'Trumpet':           { pressure: 0.70, tightness: 0.50, clench: 0.30, gas: 0.62, wetness: 0.0, thickness: 0.3, cheek: 0.55, duration: 1.6, sputter: 0.04, breathiness: 0.05, flab: 0.45, wobble: 0.5, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.6, squeeze: 0.3, rumble: 0.15, mass: 0 },
    'Rumbler':           { pressure: 0.75, tightness: 0.08, clench: 0.35, gas: 1.00, wetness: 0.2, thickness: 0.4, cheek: 0.95, duration: 2.2, sputter: 0.2, breathiness: 0.1, flab: 0.95, wobble: 0.35, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.85, squeeze: 0.6, rumble: 0.5, mass: 0 },
    'Machine Gun':       { pressure: 0.72, tightness: 0.35, clench: 0.28, gas: 0.60, wetness: 0.1, thickness: 0.3, cheek: 0.5, duration: 1.8, sputter: 0.25, breathiness: 0.05, flab: 0.5, wobble: 0.2, rhythm: 0.6, deflate: 0, muffle: 'none', thump: 0.7, squeeze: 0.45, rumble: 0.2, mass: 0 },
    'Wet One':           { pressure: 0.62, tightness: 0.30, clench: 0.30, gas: 0.68, wetness: 0.95, thickness: 0.35, cheek: 0.6, duration: 1.7, sputter: 0.4, breathiness: 0.2, flab: 0.7, wobble: 0.4, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.6, squeeze: 0.4, rumble: 0.4, mass: 0 },
    'Silent But Deadly': { pressure: 0.35, tightness: 0.95, clench: 0.95, gas: 0.95, wetness: 0.05, thickness: 0.2, cheek: 0.4, duration: 2.6, sputter: 0.05, breathiness: 1.0, flab: 0.3, wobble: 0.1, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.2, squeeze: 0.05, rumble: 0.35, mass: 0 },
    'Bathtub':           { pressure: 0.60, tightness: 0.30, clench: 0.30, gas: 0.72, wetness: 0.35, thickness: 0.1, cheek: 0.6, duration: 2.0, sputter: 0.3, breathiness: 0.15, flab: 0.6, wobble: 0.3, rhythm: 0, deflate: 0, muffle: 'bathtub', thump: 0.6, squeeze: 0.3, rumble: 0.25, mass: 0 },
    'Bean Burrito':      { pressure: 0.90, tightness: 0.30, clench: 0.30, gas: 1.00, wetness: 0.6, thickness: 0.55, cheek: 0.75, duration: 3.6, sputter: 0.5, breathiness: 0.12, flab: 0.75, wobble: 0.9, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.8, squeeze: 0.5, rumble: 0.5, mass: 0 },
    'Little Extra':      { pressure: 0.80, tightness: 0.35, clench: 0.22, gas: 0.75, wetness: 0.5, thickness: 0.7, cheek: 0.6, duration: 2.0, sputter: 0.3, breathiness: 0.08, flab: 0.7, wobble: 0.45, rhythm: 0, deflate: 0, muffle: 'none', thump: 0.75, squeeze: 0.35, rumble: 0.4, mass: 0.45 },
    'Mudslide':          { pressure: 0.78, tightness: 0.18, clench: 0.24, gas: 0.85, wetness: 0.9, thickness: 0.85, cheek: 0.8, duration: 2.4, sputter: 0.38, breathiness: 0.08, flab: 0.84, wobble: 0.58, rhythm: 0, deflate: 0.5, muffle: 'none', thump: 0.8, squeeze: 0.42, rumble: 0.8, mass: 0 },
    'Blowout':           { pressure: 1, tightness: 0.24, clench: 0.16, gas: 0.72, wetness: 0.2, thickness: 0.45, cheek: 0.7, duration: 0.6, sputter: 0.1, breathiness: 0.28, flab: 0.9, wobble: 0.45, rhythm: 0, deflate: 1, muffle: 'none', thump: 1, squeeze: 0.25, rumble: 0.45, mass: 0 },
    'Aftershock':        { pressure: 0.92, tightness: 0.41, clench: 0.32, gas: 0.92, wetness: 0.74, thickness: 0.63, cheek: 0.6, duration: 3.2, sputter: 0.88, breathiness: 0.08, flab: 0.56, wobble: 0.94, rhythm: 0.16, deflate: 0.25, muffle: 'none', thump: 0.76, squeeze: 0.5, rumble: 0.55, mass: 0 }
  };

  var NSEC = 4;              // rectal tube sections
  var ETA = 1.5e5;           // tissue spring nonlinearity (1/m^2)

  function gasMl(g) { return 20 * Math.pow(60, g); }   // Gas volume control: 20 mL .. 1.2 L

  function FartEngine(sampleRate, seed) {
    this.fs = sampleRate || 48000;
    this.os = 2;
    this.dt = 1 / (this.fs * this.os);
    this.rand = rng(seed || 12345);
    this.rrand = rng(((seed || 12345) * 7919 + 17) >>> 0);   // separate stream so the gut rumble never alters the toot itself
    this.flutterRand = rng((seed || 12345) ^ 0x58ac251);
    this.p = {};
    for (var k in DEFAULTS) this.p[k] = DEFAULTS[k];
    this.live = 1;             // live pressure multiplier (pointer Y / arrow keys)
    this.liveClench = 0;       // live clench offset (pointer X / arrow keys)
    this.gate = false;
    this.env = 0;
    this.tootTime = 0;
    this.glide = 0;
    // two-mass valve, left (L) and right (R) lips; 1 = inner (gas side) mass, 2 = outer mass
    this.x1L = 0; this.v1L = 0; this.x2L = 0; this.v2L = 0;
    this.x1R = 0; this.v1R = 0; this.x2R = 0; this.v2R = 0;
    this.U = 0; this.a1 = 0; this.a2 = 0; this.adhesion = 0; this.wasClosed = true; this.kj = 1; this.kjc = 1;
    this.adhDecay = Math.exp(-1 / (0.05 * this.fs * this.os));
    // gas pocket + soft rectal tube
    this.G = 1;                // fraction of the gas pocket left
    this.Pp = 0;               // pocket pressure (Pa)
    this.u0 = 0;               // flow pocket -> tube (m^3/s)
    this.tp = new Float64Array(NSEC); this.tu = new Float64Array(NSEC);
    this.wv = new Float64Array(NSEC); this.wd = new Float64Array(NSEC);
    this.wallVelPrev = 0;
    // cheek cavity
    this.Pc = 0; this.Uo = 0; this.UoPrev = 0; this.absZ = 0;
    // stochastic supply
    this.pocket = 1; this.pocketTarget = 1; this.pocketTimer = 0; this.pocketSlope = 0;
    this.wander = 0; this.wanderTarget = 0; this.wanderTimer = 0;
    this.rhythmPhase = 0;
    this.gt1 = 0; this.gt2 = 0;
    this.bubbles = [];
    this.jit = { clench: 0, press: 1, tight: 0, asym: 0.05 };
    this.clenchS = DEFAULTS.clench;
    // filters
    this.decim = new Biquad().set('lp', this.fs * 0.42, 0.7, this.fs * this.os);
    this.decim2 = new Biquad().set('lp', this.fs * 0.42, 0.7, this.fs * this.os);
    this.noiseLp = new Biquad().set('lp', 2600, 0.6, this.fs * this.os);
    this.wallLp = new Biquad().set('lp', 700, 0.7, this.fs * this.os);
    this.dcHp = new Biquad().set('hp', 25, 0.7, this.fs);
    this.mf = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
    this.muffleMode = null;
    this.limEnv = 0;
    this.level = 0;
    this.hiss = 0;
    this.vis = { x: 0, flow: 0, pressure: 0, level: 0, bubbles: 0, hiss: 0, gate: 0, gas: 1, clench: 0, x1: 0, x2: 0, tube: [0, 0, 0, 0], asym: 0 };
    this.recMax = Math.floor(this.fs * 30);
    this.rec = null; this.recLen = 0; this.recording = false; this.recQuiet = 0; this.recDone = false;
    this.dynCount = 0;
    // v3: cheek flutter valve (buttocks), body conduction, gut rumble, seat, listener, room
    this.xc = 0; this.vc = 0; this.vcPrev = 0; this.slap = 0; this.bodyAcc = 0;
    this.cheekLp = new Biquad().set('lp', 900, 0.7, this.fs * this.os); this.cheekNz = new Biquad().set('bp', 1400, 0.8, this.fs * this.os);
    // The outer folds trap small pockets of air between releases. Run this
    // stage at the output rate so it also works with mobile quality changes.
    this.fill = 0; this.capacity = 0; this.jet = 0;
    this.flapAge = 0; this.openTime = 0; this.closeTime = 0; this.flapStrength = 0;
    this.slack = 0; this.bathFill = 0; this.bathCapacity = 0;
    this.jetA = 1 - Math.exp(-1 / (0.006 * this.fs));
    this.flesh = new Biquad(); this.cavity = new Biquad(); this.rasp = new Biquad();
    this.bHp = new Biquad(); this.bRes = new Biquad(); this.bLp = new Biquad(); this.bLp2 = new Biquad();
    this.gurgles = []; this.rnZ = 0; this.rnZ2 = 0; this.rHold = 0; this.rumbleLvl = 0;
    this.sAir1 = new Biquad(); this.sAir2 = new Biquad(); this.sModes = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
    this.sModeG = [0, 0, 0, 0]; this.seatMode = null; this.seat = null;
    this.dirZ = 0; this.airZ = 0; this.dirZ2 = 0; this.airZ2 = 0;
    this.dcHpR = new Biquad().set('hp', 25, 0.7, this.fs);
    var maxD = Math.ceil(this.fs * 0.064);
    this.dlyN = maxD; this.erBuf = new Float32Array(maxD); this.erPos = 0;
    this.itdBuf = new Float32Array(64); this.itdPos = 0;
    this.fdn = [new Float32Array(maxD), new Float32Array(maxD), new Float32Array(maxD), new Float32Array(maxD)];
    this.fdnPos = 0; this.fdnLen = [1, 1, 1, 1]; this.fdnG = [0, 0, 0, 0]; this.fdnZ = [0, 0, 0, 0]; this.fdnA = 0.5;
    this.roomMode = null; this.room = null; this.erTaps = [];
    this.bodyLvl = 0; this.wetLvl = 0; this.oL = 0; this.oR = 0; this.oB = 0; this.oW = 0;
    this.rHoldD = Math.exp(-1 / (0.095 * this.fs));
    this.recR = null;
    // v4: liquid film on the lips, exit bubbles, spray and droplets, rectal liquid, wet tail
    this.holdT = 0; this.relF = 1; this.holdTau = 5e-4; this.filmA = 0; this.filmB = 0; this.rupA = 3e-4; this.rupB = 3e-4; this.smack = 0; this.ruptures = 0; this.ruptA = 0; this.ruptB = 0;
    this.smackBp = new Biquad().set('bp', 1800, 1.2, this.fs * this.os);
    this.sprayEnv = 0; this.sprayBp = new Biquad().set('bp', 5200, 0.9, this.fs * this.os);
    this.drops = []; this.dropTotal = 0; this.tickEnv = 0; this.tickBp = new Biquad(); this.tickD = 0.99; this.tickG = 0.5; this.tickSum = 0;
    this.popEnv = 0; this.popBp = new Biquad().set('bp', 3200, 1.0, this.fs); this.popD = Math.exp(-1 / (0.0008 * this.fs));
    this.bubTotal = 0; this.bubLastR = 0; this.bubRsum = 0;
    this.Lq = 1; this.sl = 0; this.slv = 0; this.liqMass = 1; this.liqTube = 0; this.gutBubbles = 0;
    this.tailLeft = 0; this.tailTotal = 0; this.tailP = 0; this.burstOn = false; this.burstTimer = 0; this.burstAmp = 0; this.exitWet = 0;
    this.surfMode = '';
    // v5: solid plug. plugS: -1 = resting a few cm up the tube, 0 = at the valve inlet, 1 = through the lips (passed)
    this.plugS = -1; this.plugV = 0; this.plugPassed = false; this.plugRelax = 1; this.plugOb = 0; this.plugSin = 0; this.plugG = 1; this.plugSeal = false;
    this.plugLf = 1; this.plugRf = 1; this.plugHeld = 0; this.plugMaxS = -1; this.plugHiss = 0; this.pmZ = 0; this.pmA = 1;
    this.plugNz = new Biquad().set('bp', 3800, 1.1, this.fs * this.os);
    this.plopTotal = 0; this.plopStarts = 0; this.plugSealN = 0; this.plopTimer = -1; this.plopT = 0; this.plopOn = false; this.plopSurf = ''; this.plopEnergy = 0; this.plopPeak = 0;
    this.plopPh = 0; this.plopF = 100; this.plopA = 0; this.plopD = 0.99; this.plopNA = 0; this.plopND = 0.99; this.plopChirp = 0; this.plopLast = '';
    this.plopBp = new Biquad(); this.plopLp = new Biquad().set('lp', 4000, 0.7, this.fs);
    this.derive();
    this.updateDynamics();
  }

  FartEngine.prototype.setParams = function (obj) {
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k) && k in DEFAULTS) this.p[k] = obj[k];
    // v2's 'Wooden chair' muffle is now a real seat
    if (this.p.muffle === 'chair') { this.p.muffle = 'none'; this.p.seat = 'wood'; }
    if (!(this.p.seat in SEATS)) this.p.seat = 'none';
    if (!(this.p.room in ROOMS)) this.p.room = 'dry';
    this.derive();
  };

  // Static parameters (change only when a control moves).
  FartEngine.prototype.derive = function () {
    var p = this.p;
    // valve geometry (per lip): slit length and the depth of the inner/outer masses
    this.Lw = 0.015 + 0.012 * p.flab;
    this.d1 = 0.004; this.d2 = 0.0015;
    this.stiffScale = 6.0;                         // tissue stiffness relative to a vocal fold
    this.massScale = 6.0 * (0.55 + 1.5 * p.flab) / 1.3;  // flab = heavier, floppier lips
    this.leak = p.breathiness * p.breathiness * 1.2e-5; // always-open leak area (m^2)
    this.Vg = gasMl(p.gas) * 1e-6;                // full gas pocket (m^3)
    // cheek cavity (Helmholtz resonator)
    this.V = 18e-6 * Math.pow(7, p.cheek);
    this.An = 1.6e-4 + 1.4e-4 * p.cheek;
    this.Ln = RHO * 0.025 / this.An;
    this.Cc = this.V / (RHO * C * C);
    this.fHelm = Math.sqrt(1 / (this.Ln * this.Cc)) / TWO_PI;
    this.Rn = 0.35 * Math.sqrt(this.Ln / this.Cc);
    if (this.muffleMode !== p.muffle) this.setupMuffle(p.muffle);
    if (this.seatMode !== p.seat) this.setupSeat(p.seat);
    if (this.roomMode !== p.room) this.setupRoom(p.room);
    var fs = this.fs, seat = this.seat;
    this.rasp.set('bp', 1050 + 850 * p.tightness - 420 * p.wetness * p.thickness, 0.8, fs);
    // buttocks as a soft second valve at the mouth of the cheek cavity
    var sq = Math.min(1, Math.max(0, p.squeeze));
    this.Lc = 0.04;                                   // cheek contact line (m)
    this.Sc = 4e-3;                                   // cheek area the cavity pressure pushes on (m^2)
    this.Sb = 4e-4;                                   // strip next to the gap where the jet's suction acts (m^2)
    this.mcs = 0.06 + 0.08 * p.cheek;                 // effective moving flesh (kg)
    var fC = 16 + 16 * sq + (seat ? 6 : 0);           // flesh resonance (Hz)
    this.kcs = this.mcs * Math.pow(TWO_PI * fC, 2) * (seat ? 1.2 : 1);
    this.rcs = 2 * (seat ? 0.12 : 0.08) * Math.sqrt(this.kcs * this.mcs);
    this.xcRest = seat ? -0.0002 - 0.0006 * sq : 0.006 * (1 - sq) * (1 - sq) - 0.0025 * sq;
    this.cLeak = seat ? seat.leak : 1e-6;
    this.cBern = 0.6;
    // body conduction: gas pressure shakes the tissue, a mass-loaded low-pass path (pelvis + glutes)
    var fT = 60 + 50 * (1 - p.flab);
    this.bHp.set('hp', 38, 0.7, fs); this.bRes.set('lp', fT, 0.95, fs);
    this.bLp.set('lp', 190, 0.7, fs); this.bLp2.set('lp', 230, 0.7, fs);
    this.bodyGain = 0.78e-3 * Math.pow(p.thump, 1.5) * (seat ? seat.body : 1);
    // listener: distance (1/r level, air absorption) and angle (0 = behind, 90 = side, 180 = in front)
    var d = Math.min(8, Math.max(0.5, p.distance)), th = Math.min(180, Math.max(0, p.angle)) / 180;
    this.distG = 1 / d;
    this.airA = 1 - Math.exp(-TWO_PI * (24000 / Math.pow(1 + d, 1.4)) / fs);
    var dirFc = 16000 * Math.pow(900 / 16000, Math.pow(th, 1.3));   // the body shadows a small backward source
    this.dirA = 1 - Math.exp(-TWO_PI * dirFc / fs);
    this.dirG = 1 - 0.5 * Math.pow(th, 1.5);
    var sn = Math.sin(th * Math.PI), pan = 0.65 * sn;
    this.panL = Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2; this.panR = Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
    this.itd = Math.min(60, Math.round(sn * 0.00045 * fs));
    this.wetG = this.room ? this.room.wet * Math.min(1, Math.max(0, p.mix)) : 0;
    // v4 liquid: film strength on the lips, bubble sizes, rectal liquid capacity
    var w = Math.min(1, Math.max(0, p.wetness)), th = Math.min(1, Math.max(0, p.thickness));
    var fsI = this.fs * this.os;
    this.flutterScale = Math.sqrt(fsI / 96000) * (1.05 + 1.9 * p.sputter + 1.4 * p.wobble);
    this.filmMax = w > 0.01 ? Math.pow(w, 0.8) * (0.35 + 0.65 * th) : 0;
    this.Pstick = 19200 + 57600 * th;                     // effective capillary + viscous adhesion of the film on the closed lips
    this.holdTau = (0.75 + 3.3 * th) * 1e-3;   // the film creeps and lets go under load
    this.filmGrow = 1 - Math.exp(-1 / ((0.003 + 0.012 * th) * fsI));   // re-wetting while the lips touch
    this.rMed = (0.45 + 3.6 * Math.pow(th, 1.5)) * 1e-3;  // median bubble radius (m): gloopy liquid makes bigger bubbles
    this.bubDelta = p.muffle === 'bathtub' ? 0.045 : 0.075 + 0.09 * th; // a surface film damps faster than open water
    this.VlMl = 40 * w * (0.3 + th);                   // rectal liquid capacity (mL)
    this.drainFrac = 0.35 * (1 - 0.5 * th);            // fraction of the pool carried out per gas-pocket volume
    this.smackD = Math.exp(-1 / ((0.0005 + 0.0012 * th) * fsI));
    this.sprayD = Math.exp(-1 / (0.003 * fsI));
    // v5 plug: size (diameter), softness (wetter and gloopier = softer and slipperier)
    var ms = Math.min(1, Math.max(0, p.mass || 0));
    this.plugOn = ms > 0.005;
    this.plugDn = ms;                                   // 0..1 size control
    this.plugD = 0.008 + 0.014 * ms;                    // 8-22 mm across
    this.plugAp = Math.PI * this.plugD * this.plugD / 4;
    this.plugSoft = Math.min(1, 0.25 + 0.45 * w + 0.3 * th);
    var surf = p.muffle === 'bathtub' ? 'bathtub' : p.muffle === 'blanket' ? 'blanket' : (p.seat || 'none');
    if (surf !== this.surfMode) {
      this.surfMode = surf;
      // droplet impact ticks: [band Hz, Q, gain, decay ms] per landing surface
      var S = { none: [1500, 1.5, 0.5, 0.8], wood: [2600, 3, 1.0, 2.0], plastic: [3800, 4, 1.1, 1.6], leather: [1800, 2, 0.7, 1.0], couch: [800, 1, 0.12, 0.6], blanket: [900, 1, 0.1, 0.5], bathtub: [2000, 1.2, 0.4, 1.2] }[surf] || [1500, 1.5, 0.5, 0.8];
      this.tickBp.set('bp', S[0], S[1], this.fs); this.tickG = S[2]; this.tickD = Math.exp(-1 / (S[3] * 1e-3 * this.fs));
    }
  };

  FartEngine.prototype.setupSeat = function (mode) {
    var fs = this.fs, st = SEATS[mode] || null;
    this.seatMode = mode; this.seat = st;
    var fl = [this.sAir1, this.sAir2].concat(this.sModes);
    for (var i = 0; i < fl.length; i++) { fl[i].z1 = 0; fl[i].z2 = 0; }
    if (!st) return;
    this.sAir1.set('lp', st.air[0], 0.7, fs); this.sAir2.set('lp', st.air[0] * 1.4, 0.7, fs);
    for (i = 0; i < 4; i++) {
      var m = st.modes[i];
      if (m) { this.sModes[i].set('bp', m[0], m[1], fs); this.sModeG[i] = m[2] * Math.sqrt(m[1]); } else this.sModeG[i] = 0;
    }
  };

  FartEngine.prototype.setupRoom = function (mode) {
    var fs = this.fs, rm = ROOMS[mode] || null;
    this.roomMode = mode; this.room = rm;
    this.erBuf.fill(0); for (var i = 0; i < 4; i++) { this.fdn[i].fill(0); this.fdnZ[i] = 0; }
    this.erTaps = [];
    if (!rm) return;
    for (i = 0; i < rm.er.length; i++) this.erTaps.push([Math.round(rm.er[i][0] * fs / 1000), Math.round(rm.er[i][1] * fs / 1000), rm.er[i][2]]);
    for (i = 0; i < 4; i++) {
      var len = Math.min(this.dlyN - 1, Math.round(rm.lens[i] * fs / 1000));
      this.fdnLen[i] = len;
      this.fdnG[i] = Math.pow(10, -3 * len / (fs * rm.rt));   // per-pass gain for the room's RT60
    }
    this.fdnA = 1 - Math.exp(-TWO_PI * rm.damp / fs);
    // the loop damping also eats some energy at 500 Hz; compensate so the room's RT60 holds at 500 Hz
    var a = this.fdnA, w = TWO_PI * 500 / fs, h500 = a / Math.sqrt(1 - 2 * (1 - a) * Math.cos(w) + (1 - a) * (1 - a));
    for (i = 0; i < 4; i++) this.fdnG[i] = Math.min(0.995, this.fdnG[i] / h500);
  };

  // Slowly varying physics, recomputed once per audio block: muscle tone, tissue tension,
  // rectal tube geometry. These follow the live state (clench, gas left, pocket pressure).
  FartEngine.prototype.updateDynamics = function (blockSec) {
    var p = this.p, j = this.jit;
    var ce = Math.min(1, Math.max(0, p.clench + this.liveClench + j.clench + 0.08 * this.wander));
    var a = blockSec ? 1 - Math.exp(-blockSec / 0.06) : 1;   // muscles respond in ~60 ms
    this.clenchS += (ce - this.clenchS) * a;
    var cl = this.clenchS;
    var tight = Math.min(1, Math.max(0, p.tightness + j.tight));
    // tissue tension rises when the pocket pressure stretches the tissue: pitch sags as gas runs out
    var stretch = 1 + 0.43 * Math.min(2, Math.max(0, this.Pp) / 2000);
    var glide = 1 + this.glide * Math.min(1, this.tootTime / Math.max(p.duration, 0.3));
    var Q = 0.26 * Math.pow(8.2, tight) * (1 + 0.9 * cl) * stretch * glide * this.kj * (1 + 0.15 * this.wander);
    if (this.plugOn) { this.plugUpdate(blockSec || 0, cl); Q *= 1 - 0.3 * this.plugSin * (0.4 + 0.6 * this.plugDn); }
    var ks = this.stiffScale, mm = this.massScale;
    // Steinecke-Herzel two-mass values, scaled to anal tissue (frequency x Q, compliance / Q)
    // loose tissue is heavier and only moderately softer: k ~ Q^0.75, m ~ Q^-1.25 (pitch still ~ Q)
    var Qk = Math.pow(Q, 0.75), Qm = Math.pow(Q, -1.25);
    // rectal liquid: a sloshing pool (damped ~3-6 Hz mode) that loads the lips and the tube as it shifts
    var w = p.wetness, th = p.thickness, liq = this.Lq * w;
    if (blockSec && liq > 0.005) {
      var fsl = 3 + 3 * (1 - this.Lq), wsl = TWO_PI * fsl, zsl = 0.1 + 0.4 * th, R = this.rand;
      var ex = Math.abs(this.u0) * 400; if (ex > 1) ex = 1;
      var drive = wsl * wsl * (0.4 * ex + (R() - 0.5) * 10 * (0.1 + ex) * (0.3 + 0.7 * this.env)) * (1 + this.tailP * 2);
      this.slv += (drive - wsl * wsl * this.sl - 2 * zsl * wsl * this.slv) * blockSec;
      this.sl += this.slv * blockSec;
      if (this.sl > 1) { this.sl = 1; this.slv = 0; } else if (this.sl < -1) { this.sl = -1; this.slv = 0; }
      // gas forced through the pool makes low gurgles, felt more than heard (body path)
      if (this.gurgles.length < 8 && R() < Math.abs(this.u0) * 1.2e4 * liq * blockSec) {
        var rg = (5 + 10 * R()) * 1e-3 * (0.7 + 0.6 * th);
        this.gurgles.push({ ph: 0, f: 3.26 / rg, df: 3.26 / rg * 0.8, a: 260 * liq * (0.5 + R()), d: Math.exp(-1 / ((0.02 + 0.06 * th) * this.fs)), am: 8 + 10 * R(), aph: 0 });
        this.gutBubbles++;
      }
    } else if (liq <= 0.005) { this.sl *= 0.9; this.slv *= 0.9; }
    var lv = liq * (0.6 + 0.4 * this.sl);
    this.liqMass = 1 + 0.35 * lv * (0.5 + th);
    this.liqTube = 0.3 * lv;
    this.exitWet = w * (0.35 + 0.65 * this.Lq);
    var m1 = 1.25e-4 * mm * Qm * this.liqMass, m2 = 2.5e-5 * mm * Qm * this.liqMass;
    if (this.plugOn && this.plugSin > 0) { var pml = 1 + 1.4 * this.plugSin * (0.3 + 0.7 * this.plugDn); m1 *= pml; m2 *= pml; }   // the plug in the opening loads the lips
    var k1 = 80 * ks * Qk, k2 = 8 * ks * Qk, kc = 25 * ks * Qk;
    var asym = j.asym;
    this.m1L = m1; this.m2L = m2; this.k1L = k1; this.k2L = k2;
    this.m1R = m1 * (1 + 0.5 * asym); this.m2R = m2 * (1 + 0.5 * asym);
    this.k1R = k1 * (1 - asym); this.k2R = k2 * (1 - asym);
    this.kc = kc;
    this.r1L = 2 * 0.1 * Math.sqrt(k1 * m1); this.r2L = 2 * 0.6 * Math.sqrt(k2 * m2);
    this.r1R = 2 * 0.1 * Math.sqrt(this.k1R * this.m1R); this.r2R = 2 * 0.6 * Math.sqrt(this.k2R * this.m2R);
    this.rc1L = 2 * Math.sqrt(k1 * m1); this.rc2L = 2 * Math.sqrt(k2 * m2);
    this.rc1R = 2 * Math.sqrt(this.k1R * this.m1R); this.rc2R = 2 * Math.sqrt(this.k2R * this.m2R);
    // rest gap: relaxed = slightly open, clenched = pinched shut with preload
    this.x0T = 0.6e-4 - 0.45e-3 * Math.pow(cl, 1.4);
    if (this.plugOn && this.plugSin > 0) this.x0T += 0.2e-3 * this.plugSin * (0.3 + 0.7 * this.plugDn);   // stretched around the plug
    if (this.x0 === undefined) this.x0 = this.x0T;
    // soft rectal tube: shorter and narrower as the gas pocket empties
    var G = this.G;
    var len = 0.05 + 0.09 * G, rad = 0.008 + 0.010 * G;
    var dx = len / NSEC, As = Math.PI * rad * rad;
    this.tLs = RHO * dx / As;
    this.tCa = As * dx / (RHO * C * C) * (1 - this.liqTube);
    this.tRs = 0.08 * Math.sqrt(this.tLs / this.tCa);
    this.tAs = As;
    if (this.plugOn) {
      // the plug narrows the last tube section to a gap: more inertance and resistance there (resonances move, buzz muffled)
      var g = this.plugG;
      this.plugLf = 1 / g; this.plugRf = 1 / (g * g);
      var fcm = 9000 * Math.pow(g, 1.2) + 500;
      this.pmA = 1 - Math.exp(-TWO_PI * fcm / (this.fs * this.os));
    }
    this.Sw = TWO_PI * rad * dx;
    this.Mw = 3;                                     // gut wall surface mass (kg/m^2)
    this.Kw = 1.5e5 * (0.5 + Math.min(2.5, Math.max(0, this.Pp) / 1200));  // tension rises with distension
    this.Rw = 1.6 * Math.sqrt(this.Kw * this.Mw) + 300;  // lossy soft tissue
    this.L0 = RHO * 0.02 / As;
    this.R0 = 0.1 * Math.sqrt(this.L0 / this.tCa);
    // slack (low-pressure) soft tissue around the outlet soaks up the highs: duller when the push is weak
    var fAbs = 300 + 2700 * Math.pow(Math.min(1, Math.max(0, this.Pp) / 3000), 1.5);
    this.absA = 1 - Math.exp(-TWO_PI * fAbs / (this.fs * this.os));
    var Vnow = Math.max(this.Vg * G, 0.04 * this.Vg);
    this.Cp = Vnow / (RHO * C * C) * 3;              // pocket + compliant abdominal wall
    this.Rab = 0.006 / (this.Vg / (RHO * C * C) * 3);
  };

  FartEngine.prototype.setupMuffle = function (mode) {
    var fs = this.fs, mf = this.mf;
    this.muffleMode = mode;
    for (var i = 0; i < mf.length; i++) { mf[i].z1 = 0; mf[i].z2 = 0; }
    if (mode === 'chair') {
      mf[0].set('lp', 1100, 0.7, fs); mf[1].set('pk', 170, 4, fs, 9); mf[2].set('pk', 430, 5, fs, 6); mf[3].set('lp', 2500, 0.7, fs);
      this.muffleGain = 0.8;
    } else if (mode === 'blanket') {
      mf[0].set('lp', 420, 0.7, fs); mf[1].set('lp', 520, 0.7, fs); mf[2].set('pk', 120, 1, fs, 3); mf[3].set('lp', 900, 0.7, fs);
      this.muffleGain = 0.75;
    } else if (mode === 'bathtub') {
      mf[0].set('lp', 650, 0.7, fs); mf[1].set('lp', 900, 0.7, fs); mf[2].set('pk', 250, 2, fs, 4); mf[3].set('lp', 2000, 0.7, fs);
      this.muffleGain = 0.3;
    } else {
      mf[0].set('lp', 9000, 0.7, fs); mf[1].set('lp', 12000, 0.7, fs); mf[2].set('pk', 1000, 1, fs, 0); mf[3].set('lp', 15000, 0.7, fs);
      this.muffleGain = 1;
    }
  };

  FartEngine.prototype.noteOn = function () {
    var R = this.rand, p = this.p;
    this.gate = true;
    this.tootTime = 0;
    this.tailLeft = this.tailP = this.fill = this.slack = this.bathFill = 0;
    this.capacity = 0.35 + R() * 0.85; // first seal, in mL
    this.bathCapacity = 1 + R() * 3;
    this.pushAttack = 0.004 + 0.014 * R() * (1 - p.pressure);
    this.pushPeak = 0.24 + 0.32 * R();
    this.pushDecay = 0.045 + 0.11 * R();
    this.rhythmPhase = 0;
    this.pocket = 1; this.pocketTarget = 1; this.pocketTimer = 0.09 + R() * 0.12; this.pocketSlope = 0;
    this.glide = (R() * 0.5 - 0.25) * p.wobble * 0.5 - 0.22 * p.deflate - 0.09;
    // per-toot human variation: nobody clenches or pushes exactly the same twice
    var h = 0.4 + p.wobble;
    this.jit = {
      clench: (R() - 0.5) * 0.12 * h,
      press: 1 + (R() - 0.5) * 0.18 * h,
      tight: (R() - 0.5) * 0.06 * h,
      asym: 0.03 + 0.10 * p.flab * R() + 0.08 * p.wobble * R()   // left/right lip mismatch
    };
    if (this.plugOn) this.resetPlug();
    if (!this.rec) { this.rec = new Float32Array(this.recMax); this.recR = new Float32Array(this.recMax); }
    this.recLen = 0; this.recording = true; this.recQuiet = 0; this.recDone = false;
  };
  FartEngine.prototype.noteOff = function () {
    this.gate = false;
    // a wet toot does not stop clean: leftover gas sputters through the liquid for a moment
    var ew = this.exitWet;
    if (ew > 0.25 && this.G > 0.03) {
      this.tailTotal = this.tailLeft = (0.15 + 0.48 * ew) * (0.5 + 0.5 * Math.min(1, this.G * 2));
      this.burstTimer = 0.025 + this.rand() * 0.065; this.burstOn = false;
    }
  };
  FartEngine.prototype.setLive = function (v) { this.live = Math.min(Math.max(v, 0.2), 1.5); };
  FartEngine.prototype.setLiveClench = function (v) { this.liveClench = Math.min(Math.max(v, -1), 1); };
  FartEngine.prototype.refill = function () { this.G = 1; this.Lq = 1; this.resetPlug(); };
  // v5: the plug, overdamped against the wet wall: pocket pressure pushes it, wall friction (less when slippery)
  // and the sphincter resist it. Inside the opening the lips first resist (cos > 0), then close behind it and push it out.
  FartEngine.prototype.plugUpdate = function (bs, cl) {
    var R = this.rand, Dn = this.plugDn, soft = this.plugSoft;
    if (!this.plugPassed && bs > 0) {
      var s = this.plugS;
      // everything as pressures on the plug's cross-section: push, wall friction, sphincter squeeze (Pa)
      var Pf = (300 + 400 * Dn) * (1 - 0.6 * this.exitWet) * (1.1 - 0.4 * soft);
      // the involuntary inner sphincter relaxes once the plug presses on it (recto-anal inhibitory reflex, ~0.7 s);
      // only the voluntary squeeze (clench) keeps holding
      if (s > -0.2) this.plugRelax += (0.25 - this.plugRelax) * (1 - Math.exp(-bs / 0.7));
      var Pl = (700 + 1300 * Dn) * (0.35 * this.plugRelax + 4.0 * Math.pow(cl, 1.5)) * (1.15 - 0.4 * soft);
      var Fl = 0;
      if (s >= 0) Fl = Pl * Math.cos(Math.PI * s);
      else if (s > -0.15) Fl = Pl * (1 + s / 0.15);
      var net = Math.max(0, this.Pp - this.Pc) * 0.9 - Fl, b = 8000 * (1 + 2 * this.p.thickness);
      var v = 0;
      if (net > Pf) v = (net - Pf) / b; else if (net < -Pf) v = (net + Pf) / b;
      var path = s < 0 ? 0.04 : 1.5 * this.plugD;
      this.plugV = v;
      s += v * bs / path;
      if (s < -1) s = -1;
      if (s > 0 && s < 1 && Math.abs(v) < 1e-4) this.plugHeld += bs;   // held partway by the lips
      if (s >= 1) {
        // through: the lips snap shut behind it; it falls and lands
        s = 1; this.plugPassed = true; this.plopTotal++;
        var surf = this.surfMode;
        this.plopSurf = surf;
        this.plopTimer = surf === 'none' ? 0.39 : surf === 'bathtub' ? 0.06 : 0.05;   // ~0.75 m to the floor when standing
        if (this.filmMax > 0) this.smack += 0.25 * this.filmMax;
      }
      this.plugS = s;
      if (s > this.plugMaxS) this.plugMaxS = s;
    }
    var s2 = this.plugS, occ = 0.5 + 0.42 * Dn;
    if (this.plugPassed) { this.plugOb = 0; this.plugSin = 0; }
    else {
      this.plugOb = s2 < 0 ? occ * (0.35 + 0.65 * (1 + s2)) * (s2 > -0.3 ? 1 + 0.25 * (s2 + 0.3) / 0.3 : 1) : occ * 1.25 * (1 - 0.7 * s2);
      this.plugSin = s2 > 0 ? Math.sin(Math.PI * s2) : 0;
    }
    // a soft plug against a wet wall seals and unseals: sputtery leaks past it
    if (bs > 0 && this.plugOb > 0.3) {
      if (R() < bs * (5 + 22 * soft) * (0.4 + this.env)) { this.plugSeal = !this.plugSeal && R() < 0.6; if (this.plugSeal) this.plugSealN++; }
    } else this.plugSeal = false;
    var g = 1 - this.plugOb;
    if (this.plugSeal) g *= 0.3;
    this.plugG = Math.max(0.03, g);
  };
  // the plop: a soft, damped landing whose sound depends on what it lands on
  var PLOPS = {   // [tone Hz, tone decay s, noise band Hz, noise Q, noise level, tone level, lowpass Hz]
    none: [120, 0.05, 700, 1.0, 0.5, 1.0, 2500],       // floor (standing)
    wood: [210, 0.045, 1300, 1.6, 0.7, 1.0, 4000],
    plastic: [300, 0.035, 1900, 1.8, 0.8, 0.9, 5000],
    couch: [85, 0.06, 420, 0.8, 0.25, 0.45, 900],
    leather: [160, 0.04, 950, 1.4, 0.6, 0.8, 3200],
    blanket: [80, 0.05, 350, 0.8, 0.15, 0.35, 500],
    bathtub: [260, 0.07, 1500, 1.0, 0.5, 1.0, 3500]  // water: an upward-chirping cavity "plop" plus a splash
  };
  FartEngine.prototype.startPlop = function () {
    var P = PLOPS[this.plopSurf] || PLOPS.none, fs = this.fs, R = this.rand, Dn = this.plugDn, soft = this.plugSoft;
    var big = 0.55 + 0.45 * Dn;
    this.plopF = P[0] * (1.15 - 0.3 * Dn) * (1 - 0.15 * soft);
    this.plopA = 0.16 * P[5] * big; this.plopD = Math.exp(-1 / (P[1] * fs));
    this.plopNA = 0.05 * P[4] * big * (1.2 - 0.5 * soft) + 0.03 * soft * this.p.wetness * big;   // a little squish when it is soft and wet
    this.plopND = Math.exp(-1 / ((0.012 + 0.01 * soft) * fs));
    this.plopBp.set('bp', P[2], P[3], fs); this.plopLp.set('lp', P[6], 0.7, fs);
    this.plopChirp = this.plopSurf === 'bathtub' ? 2.6 : -0.45;   // water plop chirps up; a thud sags
    this.plopPh = 0; this.plopT = 0; this.plopOn = true; this.plopLast = this.plopSurf; this.plopStarts++;
    if (this.plopSurf === 'bathtub') for (var i = 0; i < 4; i++) this.spawnBubble(0.003 + 0.005 * R(), 0.03 + 0.03 * R());
  };
  FartEngine.prototype.plopSample = function () {
    var fs = this.fs;
    if (this.plopTimer > 0) { this.plopTimer -= 1 / fs; if (this.plopTimer <= 0) this.startPlop(); return 0; }
    if (!this.plopOn) return 0;
    this.plopT += 1 / fs;
    var f = this.plopF * (1 + this.plopChirp * Math.min(1, this.plopT / 0.04));
    this.plopPh += f / fs; if (this.plopPh > 1) this.plopPh -= 1;
    var att = Math.min(1, this.plopT / 0.002);
    var y = Math.sin(TWO_PI * this.plopPh) * this.plopA * att + this.plopBp.run(this.rand() * 2 - 1) * this.plopNA;
    this.plopA *= this.plopD; this.plopNA *= this.plopND;
    y = this.plopLp.run(y);
    this.plopEnergy += y * y; if (Math.abs(y) > this.plopPeak) this.plopPeak = Math.abs(y);
    if (this.plopA < 1e-5 && this.plopNA < 1e-5) { this.plopOn = false; this.plopA = this.plopNA = 0; }
    return y;
  };
  FartEngine.prototype.resetPlug = function () {
    this.plugS = -1; this.plugV = 0; this.plugPassed = false; this.plugHeld = 0; this.plugRelax = 1; this.plugMaxS = -1; this.plugSeal = false;
    this.plugOb = 0; this.plugSin = 0; this.plugG = 1;
  };
  FartEngine.prototype.newRupture = function () {
    var R = this.rand;
    return (0.04 + 0.12 * this.p.thickness + 0.1 * R()) * 1e-3 * (0.6 + 0.8 * R());
  };

  FartEngine.prototype.spawnBubble = function (radius, amp) {
    this.bubbleCount = (this.bubbleCount || 0) + 1;
    this.bubTotal++; this.bubLastR = radius; this.bubRsum += radius;
    if (this.bubbles.length >= 64) return;
    var f = Math.min(0.28 * this.fs, 3.26 / radius);  // leave headroom for the upward chirp on Lite
    var tau = 1 / (Math.PI * f * this.bubDelta);   // ring-down from the damping constant
    var R = this.rand;
    // thick liquid holds bubbles at the surface until they burst with a pop; thin liquid lets them ring out
    var burst = R() < 0.25 + 0.6 * this.p.thickness ? Math.floor((1.5 + 5 * R()) * tau * this.fs) : -1;
    this.bubbles.push({ ph: 0, f: f, df: f * 0.3 / (3 * tau), a: amp, d: Math.exp(-1 / (tau * this.fs)), n: 0, burst: burst, r: radius });
  };
  // Exit bubble with a radius drawn from a log-normal distribution around the liquid's median size
  FartEngine.prototype.exitBubbleRadius = function () {
    var R = this.rand, g = (R() + R() + R() + R() - 2) * 1.22;
    return Math.min(0.02, Math.max(0.00025, this.rMed * Math.exp(0.6 * g)));
  };

  FartEngine.prototype.tick = function () {
    var p = this.p, dt = this.dt, R = this.rand;
    var fsI = this.fs * this.os;
    // --- abdominal push ---
    var gateOn = this.gate ? 1 : 0;
    var envRate = dt / (gateOn ? this.pushAttack : 0.022);
    this.env += (gateOn - this.env) * envRate;
    if (this.env < 1e-9) this.env = 0;
    // stochastic gas pockets (sputter); gets worse as the pocket empties
    var s = Math.min(1, p.sputter + 0.7 * Math.pow(1 - this.G, 3));
    this.pocketTimer -= dt;
    if (this.pocketTimer <= 0) {
      // Pressure peaks on a renewed push and eases off across the contraction.
      // Wet catches briefly pinch off flow before the next rebound.
      var rebound = this.pocketTarget < 0.3;
      if (!rebound && R() < 0.86 * s + 0.12 * this.exitWet) {
        this.pocketTarget = R() * 0.17;
        this.pocketTimer = 0.024 + R() * (0.045 + s * 0.12);
        this.pocketSlope = 0;
      } else {
        this.pocketTarget = rebound ? 1.04 + R() * 0.32 : 0.87 + 0.24 * R();
        this.pocketTimer = 0.068 + R() * (0.27 - 0.19 * s);
        this.pocketSlope = (0.1 + R() * (0.18 + 0.21 * p.wobble)) / this.pocketTimer;
      }
    }
    this.pocketTarget -= this.pocketSlope * dt;
    this.pocket += (this.pocketTarget - this.pocket) * dt / (this.pocketTarget > this.pocket ? 0.006 : 0.012);
    this.wanderTimer -= dt;
    if (this.wanderTimer <= 0) { this.wanderTarget = (R() * 2 - 1) * p.wobble; this.wanderTimer = 0.08 + R() * 0.25; }
    this.wander += (this.wanderTarget - this.wander) * dt / 0.055;
    var rhythmGain = 1;
    if (p.rhythm > 0) {
      var rate = 6 + 10 * p.rhythm;
      this.rhythmPhase += rate * dt * (1 + 0.15 * this.wander);
      if (this.rhythmPhase >= 1) this.rhythmPhase -= 1;
      var ph = this.rhythmPhase;
      rhythmGain = ph < 0.55 ? Math.sin(Math.PI * ph / 0.55) : 0.0;
      rhythmGain = 1 - p.rhythm + p.rhythm * rhythmGain;
    }
    var deflateGain = 1;
    if (p.deflate > 0) {
      var T = Math.max(p.duration, 0.3);
      deflateGain = 1 - p.deflate * (1 - Math.exp(-2.2 * this.tootTime / T)) * 0.45;
    }
    // gas squeezing through gut folds: band-limited random pressure flutter (shimmer)
    this.gt1 += ((R() * 2 - 1) - this.gt1) * dt * 350; this.gt2 += (this.gt1 - this.gt2) * dt * 350;
    var gutT = 1 + this.gt2 * this.flutterScale;
    var Pab = (300 + 3500 * p.pressure) * gutT * this.jit.press * this.live * this.env * this.pocket * rhythmGain * deflateGain * (1 + 0.1 * this.wander);
    if (gateOn) {
      Pab *= 1 + this.pushPeak;
      this.pushPeak -= this.pushPeak * dt / this.pushDecay;
    }
    if (this.tailLeft > 0 && !this.gate) {
      this.tailLeft -= dt; this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        if (this.burstOn) { this.burstOn = false; this.burstTimer = 0.02 + 0.12 * R(); }
        else {
          this.burstOn = true; this.burstTimer = 0.012 + 0.06 * R(); this.burstAmp = (0.45 + 0.75 * R()) * Math.sqrt(Math.max(0, this.tailLeft / this.tailTotal));
          var nbb = 1 + Math.floor(3 * R());   // each burst blurts gas through the liquid
          for (var bi = 0; bi < nbb; bi++) { var rb0 = this.exitBubbleRadius() * (1 + R()); this.spawnBubble(rb0, (0.004 + 7 * rb0) * this.exitWet); }
        }
      }
      this.tailP += ((this.burstOn ? this.burstAmp : 0) - this.tailP) * dt * 380;
    } else if (this.tailP > 1e-9) this.tailP *= 1 - dt * 380;
    else this.tailP = 0;
    Pab += (300 + 3500 * p.pressure) * 0.75 * this.tailP * this.live;
    if (this.gate || this.env > 0 || this.tailLeft > 0) this.tootTime += dt;

    // --- gas pocket: pressure only transmits while there is gas left to push ---
    var G = this.G;
    // the push only transmits while there is gas to push, and a fuller (stretched) rectum adds elastic recoil
    var trans = G * 1.06 / (G + 0.06) * (0.5 + 0.5 * G);
    var recoil = 350 * G * this.env;
    var Qpush = (Pab * trans + recoil - this.Pp) / this.Rab;
    // --- soft rectal tube (lumped sections with yielding walls) ---
    var tp = this.tp, tu = this.tu, wv = this.wv, wd = this.wd;
    var Ls = this.tLs, Ca = this.tCa, Rs = this.tRs;
    this.u0 += (this.Pp - tp[0] - this.R0 * this.u0) / this.L0 * dt;
    tu[0] = this.u0;
    var lastK = this.plugOn ? NSEC - 1 : NSEC;
    for (var kk = 1; kk < lastK; kk++) tu[kk] += (tp[kk - 1] - tp[kk] - Rs * tu[kk]) / Ls * dt;
    if (this.plugOn) {   // the gap past the plug: narrower, so heavier and lossier
      kk = NSEC - 1; tu[kk] += (tp[kk - 1] - tp[kk] - Rs * this.plugRf * tu[kk]) / (Ls * this.plugLf) * dt;
    }
    var Pu = tp[NSEC - 1], Pd = this.Pc;

    // --- two-mass valve (left and right lips) ---
    this.x0 += (this.x0T - this.x0) * 0.002;          // de-zipper the block-rate rest gap
    var Lw = this.Lw, x0 = this.x0;
    var a1 = Lw * (2 * x0 + this.x1L + this.x1R);
    var a2 = Lw * (2 * x0 + this.x2L + this.x2R);
    var amin = a1 < a2 ? a1 : a2;
    var A = (amin > 0 ? amin : 0) + this.leak + 1e-9;
    var Lg = RHO * (this.d1 + this.d2) / Math.max(A, 2e-6);
    var Kk = RHO / (2 * A * A);
    // viscous (Poiseuille slit) loss: dominant in narrow gaps, as in Ishizaka-Flanagan
    var Ae = Math.max(A, 2e-7);
    var Rv = 1.2e5 + 12 * 1.8e-5 * (this.d1 + this.d2) * Lw * Lw / (Ae * Ae * Ae);
    var vel = Math.min(Math.abs(this.U) / A, Math.sqrt(2 * Math.max(Pu - Pd, 0) / RHO) + 4);
    var turb = Math.max(0, vel - 6);
    var Pn = 0.02 * RHO * turb * turb * (R() * 2 - 1) * (0.12 + p.breathiness);
    this.hiss += (Math.abs(Pn) - this.hiss) * 0.001;
    var drive = Pu - Pd + Pn;
    var bq = Rv + Lg / dt, c = drive + Lg * this.U / dt;
    var ac = Math.abs(c);
    var U = (2 * ac) / (bq + Math.sqrt(bq * bq + 4 * Kk * ac));
    if (c < 0) U = -U;
    this.U = U;
    // pressures acting on the inner (1) and outer (2) masses
    var P1, P2;
    if (a1 <= 0) { P1 = Pu; P2 = Pd; }
    else if (a2 <= 0) { P1 = Pu; P2 = Pu; }
    else {
      var v1 = U / a1;
      P1 = Pu - 0.5 * RHO * v1 * v1;
      if (P1 < Pd) P1 = Pd;
      P2 = Pd;
    }
    var buffet = Pn * 2.5;                       // turbulent pressure buffets the lips
    var F1a = (P1 + buffet) * Lw * this.d1, F2a = (P2 + buffet) * Lw * this.d2;
    var kq = this.kjc, kc = this.kc * kq;
    var pen1 = a1 < 0 ? -a1 / (2 * Lw) : 0, pen2 = a2 < 0 ? -a2 / (2 * Lw) : 0;
    // liquid film between the lips: re-wets while they touch, holds them shut, then stretches and tears open
    var adh = 0, adhO = 0, fv = 0;
    if (this.filmMax > 0) {
      var Fs = this.Pstick * Lw * this.d1, op = a1 / Lw;
      if (op <= 0) {
        this.filmA += (this.filmMax - this.filmA) * this.filmGrow; this.filmB += (this.filmMax * (0.8 + 0.2 * R()) - this.filmB) * this.filmGrow;
        this.holdT += dt;
        this.relF = Math.exp(-this.holdT / this.holdTau);
        adh = 0.5 * (this.filmA + this.filmB) * Fs * this.relF;
      } else {
        this.holdT = 0; Fs *= 0.25 * this.relF;   // once open, only the crept, stretched film still pulls
        // two halves of the slit, each tearing at its own random gap: the break-up is uneven
        if (this.filmA > 0.01) {
          if (op < this.rupA) adhO += 0.5 * this.filmA * Fs * (1 - op / this.rupA);
          else { this.smack += this.filmA * (0.3 + 0.7 * p.thickness) * (0.6 + 0.8 * R()); this.filmA *= 0.05 + 0.25 * R(); this.rupA = this.newRupture(); this.ruptures++; this.ruptA = this.tootTime; }
        }
        if (this.filmB > 0.01) {
          if (op < this.rupB) adhO += 0.5 * this.filmB * Fs * (1 - op / this.rupB);
          else { this.smack += this.filmB * (0.3 + 0.7 * p.thickness) * (0.6 + 0.8 * R()); this.filmB *= 0.05 + 0.25 * R(); this.rupB = this.newRupture(); this.ruptures++; this.ruptB = this.tootTime; }
        }
        // gas pushing through the gap thins the stretched film until it gives way
        var thin = 1 - dt * (40 + 6 * vel) / (0.4 + p.thickness);
        this.filmA *= thin; this.filmB *= thin;
        fv = 0.35 * (this.filmA + this.filmB) * p.thickness;   // viscous drag of the stretched film
      }
    }
    var xx, F;
    // left lip
    xx = this.x1L;
    F = F1a - kq * this.k1L * xx * (1 + ETA * xx * xx) - this.r1L * this.v1L - kc * (xx - this.x2L) - adhO - fv * this.rc1L * this.v1L;
    if (pen1 > 0) F += 3 * kq * this.k1L * pen1 - this.rc1L * this.v1L - adh;
    this.v1L += F / this.m1L * dt;
    xx = this.x2L;
    F = F2a - kq * this.k2L * xx * (1 + ETA * xx * xx) - this.r2L * this.v2L - kc * (xx - this.x1L);
    if (pen2 > 0) F += 3 * kq * this.k2L * pen2 - this.rc2L * this.v2L;
    this.v2L += F / this.m2L * dt;
    // right lip
    xx = this.x1R;
    F = F1a - kq * this.k1R * xx * (1 + ETA * xx * xx) - this.r1R * this.v1R - kc * (xx - this.x2R) - adhO - fv * this.rc1R * this.v1R;
    if (pen1 > 0) F += 3 * kq * this.k1R * pen1 - this.rc1R * this.v1R - adh;
    this.v1R += F / this.m1R * dt;
    xx = this.x2R;
    F = F2a - kq * this.k2R * xx * (1 + ETA * xx * xx) - this.r2R * this.v2R - kc * (xx - this.x1R);
    if (pen2 > 0) F += 3 * kq * this.k2R * pen2 - this.rc2R * this.v2R;
    this.v2R += F / this.m2R * dt;
    this.x1L += this.v1L * dt; this.x2L += this.v2L * dt; this.x1R += this.v1R * dt; this.x2R += this.v2R * dt;
    if (this.x1L > 0.005) { this.x1L = 0.005; this.v1L = 0; } else if (this.x1L < -0.003) { this.x1L = -0.003; this.v1L = 0; }
    if (this.x2L > 0.005) { this.x2L = 0.005; this.v2L = 0; } else if (this.x2L < -0.003) { this.x2L = -0.003; this.v2L = 0; }
    if (this.x1R > 0.005) { this.x1R = 0.005; this.v1R = 0; } else if (this.x1R < -0.003) { this.x1R = -0.003; this.v1R = 0; }
    if (this.x2R > 0.005) { this.x2R = 0.005; this.v2R = 0; } else if (this.x2R < -0.003) { this.x2R = -0.003; this.v2R = 0; }
    this.a1 = a1; this.a2 = a2;

    var closed = amin <= 0;
    if (!closed && this.wasClosed) {
      this.kj = 1 + (R() - 0.5) * 0.06 * (0.5 + p.wobble + p.wetness);
      // cycle-to-cycle tissue jitter: soft folds never close the same way twice
      var gsn = (R() + R() + R() - 1.5) * 2;
      this.kjc = 1 + gsn * (0.08 + 0.08 * p.flab + 0.06 * p.wetness + 0.04 * p.wobble);
      if (this.kjc < 0.6) this.kjc = 0.6;
    }
    // each time the lips part, the gas front pushes a bubble or two out through the exit liquid
    if (!closed && this.wasClosed && this.exitWet > 0.05 && Pu > 50 && R() < this.exitWet * 0.8) {
      var nbo = 1 + Math.floor(R() * 2 * this.exitWet);
      for (var ib = 0; ib < nbo; ib++) { var rbo = this.exitBubbleRadius(); this.spawnBubble(rbo, (0.015 + 16 * rbo) * (0.4 + 0.6 * this.exitWet)); }
    }
    this.wasClosed = closed;
    // --- liquid at the exit: bubbles, spray, droplets ---
    var ew = this.exitWet;
    if (ew > 0.02 && U > 0) {
      // Rate from bulk volume, then draw the size. Dividing by each candidate
      // bubble's volume instead strongly favors tiny, high-pitched bubbles.
      if (R() < U * dt * ew * ew * 3e5 / (0.5 + p.thickness)) {
        var rb = this.exitBubbleRadius();
        this.spawnBubble(rb, (0.012 + 14 * rb) * (0.4 + 0.6 * ew));
      }
      // a fast jet tears the liquid into droplets: short bright noise bursts, then impact ticks where they land
      if (vel > 12 && R() < (vel - 12) * ew * ew * (1 - 0.6 * p.thickness) * 25 * dt) {
        this.sprayEnv += 0.012 * Math.min(2, vel / 30) * (0.3 + R());
        this.dropTotal++;
        if (this.drops.length < 32) this.drops.push(Math.floor((0.03 + 0.15 * R()) * this.fs), 0.3 + 0.7 * R());
      }
      // liquid leaves with the gas
      this.Lq -= U * dt * this.drainFrac * this.Lq / this.Vg;
      if (this.Lq < 0) this.Lq = 0;
    }
    // In water, several valve cycles feed one bubble. Its volume at
    // detachment sets its pitch; don't play a fixed chirp on every opening.
    if (this.muffleMode === 'bathtub' && U > 0) {
      this.bathFill += U * dt * 1e6;
      if (this.bathFill >= this.bathCapacity) {
        var radius = Math.cbrt(this.bathFill * 1e-6 / 4.18879);
        this.spawnBubble(radius, 0.06 + 12 * radius);
        this.bathFill = 0;
        this.bathCapacity = 0.5 + (1.5 + 12 * p.cheek) * R() * R();
      }
    }

    // --- tube walls and section pressures ---
    var Mw = this.Mw, Kw = this.Kw, Rw = this.Rw, Sw = this.Sw, wallVel = 0;
    for (kk = 0; kk < NSEC; kk++) {
      wv[kk] += (tp[kk] - Rw * wv[kk] - Kw * wd[kk]) / Mw * dt;
      wd[kk] += wv[kk] * dt;
      var out = kk < NSEC - 1 ? tu[kk + 1] : U;
      tp[kk] += (tu[kk] - out - Sw * wv[kk]) / Ca * dt;
      wallVel += Sw * wv[kk];
    }
    // --- gas pocket ---
    this.Pp += (Qpush - this.u0) / this.Cp * dt;
    if (U > 0) this.G -= U * dt / this.Vg;              // gas leaves the body through the valve
    if (!this.gate) { this.G += (1 - this.G) * dt / 0.5; this.Lq += (1 - this.Lq) * dt / 4; }  // gas (and, slower, liquid) re-accumulate between toots
    if (this.G < 0) this.G = 0; else if (this.G > 1) this.G = 1;

    // --- cheek cavity (Helmholtz) ---
    this.Pc += (U - this.Uo) / this.Cc * dt;
    // the buttocks: a heavy, soft flap valve at the cavity mouth (implicit Bernoulli + inertance solve)
    var gap = this.xcRest + this.xc;
    var Ac = (gap > 0 ? gap * this.Lc : 0) + this.cLeak;
    var Kcv = RHO / (2 * Ac * Ac);
    var bn = this.Ln / dt + this.Rn, cn = this.Ln / dt * this.Uo + this.Pc, acn = Math.abs(cn);
    var Uo = (2 * acn) / (bn + Math.sqrt(bn * bn + 4 * Kcv * acn));
    this.Uo = cn < 0 ? -Uo : Uo;
    var vj = Math.min(Math.abs(this.Uo) / Ac, 60);
    var Fc = this.Pc * this.Sc - 0.5 * RHO * vj * vj * this.cBern * this.Sb - this.kcs * this.xc - this.rcs * this.vc;
    var slap = 0;
    if (gap < 0) { slap = -gap * this.kcs * 4; Fc += slap - 2 * this.rcs * this.vc; }
    this.vc += Fc / this.mcs * dt; this.xc += this.vc * dt;
    if (this.xc > 0.02) { this.xc = 0.02; this.vc = 0; } else if (this.xc < -0.01) { this.xc = -0.01; this.vc = 0; }
    this.slap = slap;
    // pressure shaking the tissue (rectum, cheek cavity, flesh slapping) feeds the body-borne path
    this.bodyAcc += 0.5 * Pu + 0.04 * this.Pc + slap / this.Sc * 0.01;
    var dU = (this.Uo - this.UoPrev) / dt;
    this.UoPrev = this.Uo;
    this.absZ += (0.19 * dU - this.absZ) * this.absA;
    var rad = this.absZ;
    // soft tissue of the rectal wall vibrates and radiates a little low "body"
    var dW = (wallVel - this.wallVelPrev) / dt;
    this.wallVelPrev = wallVel;
    rad += this.wallLp.run(dW) * 0.15;
    rad += this.noiseLp.run(Pn) * 0.004 * (0.15 + p.breathiness);
    // the cheeks themselves: moving flesh pushes air (the flap of the 'brrap'), and the jet rasps through the gap
    var dvc = (this.vc - this.vcPrev) / dt; this.vcPrev = this.vc;
    rad += this.cheekLp.run(dvc) * this.Sc * 0.06;
    if (this.smack > 1e-5 || this.sprayEnv > 1e-6) {
      rad += this.smackBp.run((R() * 2 - 1)) * this.smack * 0.5 + this.sprayBp.run(R() * 2 - 1) * this.sprayEnv;
      this.smack *= this.smackD; this.sprayEnv *= this.sprayD;
    }
    var tj = vj > 8 ? (vj - 8) : 0;
    rad += this.cheekNz.run((R() * 2 - 1) * tj * tj) * 2.5e-4 * (gap < 0.003 ? 1 : 0.2);
    if (this.plugOn) {
      // the plug muffles the buzz, and gas squeezing past it through the narrow gap hisses
      this.pmZ += (rad - this.pmZ) * this.pmA; rad = this.pmZ;
      if (this.plugOb > 0.05) {
        var vg = Math.abs(tu[NSEC - 1]) / (this.tAs * this.plugG);
        var tg = vg < 4 ? vg : 4;   // turbulent gap noise ~ v^2 (quieter once the plug is in the opening itself)
        var hz = this.plugNz.run(R() * 2 - 1) * tg * tg * 0.07 * this.plugOb * Math.max(0, 1 - 1.6 * this.plugSin);
        this.plugHiss += (Math.abs(hz) - this.plugHiss) * 0.001;
        rad += hz;
      }
    }
    return rad;
  };

  // Air trapped between the outer folds lifts them apart. The tissue does
  // not fully relax between pulses; slack affects both the next seal and
  // the resonances excited by this one.
  FartEngine.prototype.releaseFold = function (drive) {
    var p = this.p, R = this.flutterRand, wet = this.exitWet, sticky = wet * p.thickness;
    var tension = p.tightness + 0.7 * this.clenchS;
    this.slack = 0.6 * this.slack + (R() - 0.5) * (0.18 + 0.28 * p.wobble + 0.22 * wet);
    var stretch = (1 + 0.65 * p.flab + 0.4 * sticky) / (1 + tension);
    var jitter = (R() - 0.5) * (0.15 + 0.28 * wet + 0.22 * p.sputter);
    this.capacity = (1.8 + this.jet * 0.008) * stretch * Math.max(0.45, 1 + this.slack + jitter);
    this.fill = 0;

    // The opening swells more slowly than it seals. Keep the pulse shorter
    // than the expected fill interval, with a variable contact speed.
    var width = Math.min(0.0065, 0.62 * this.capacity / this.jet,
      (0.0025 + 0.0022 * p.flab + 0.001 * sticky) * (1 + this.slack * 0.6) / (1 + 0.3 * tension));
    this.openTime = width * (0.56 + 0.2 * R());
    this.closeTime = width - this.openTime;
    this.flapAge = 0;
    this.flapStrength = Math.sqrt(drive) * (1 - p.breathiness) * (0.67 + 0.54 * R());
    var shift = 1 + 0.25 * drive - 0.28 * this.slack;
    this.flesh.set('bp', (183 + 100 * tension - 68 * p.flab) * shift, 0.83, this.fs);
    this.cavity.set('bp', (860 - 420 * p.cheek + 135 * tension) * shift, 1.25, this.fs);
    if (R() < wet * wet * 0.56) {
      // A liquid bridge holds the folds together, then lets out a pair
      // of different-sized bubbles and delays the next opening.
      var size = (0.003 + 0.009 * R()) * (0.55 + sticky);
      this.spawnBubble(size, this.flapStrength * (0.06 + 0.16 * sticky));
      this.spawnBubble(size * (0.4 + 0.35 * R()), this.flapStrength * 0.075);
      this.capacity *= 1 + sticky * R();
    }
  };

  FartEngine.prototype.flutterSample = function (air) {
    var p = this.p, flow = Math.max(0, this.Uo) * 1e6; // mL/s
    this.jet += (flow - this.jet) * this.jetA;
    var drive = Math.min(1, this.jet / (this.jet + 110) * Math.max(0, this.Pp) / 1650);
    if (drive > 0.012) {
      this.fill += (0.62 * flow + 0.38 * this.jet) / this.fs;
      if (this.fill >= this.capacity && this.flapAge >= this.openTime + this.closeTime) this.releaseFold(drive);
    }

    // Approximate flow by a smoothstep on each side of the pulse. Radiated
    // pressure follows its derivative, so the shorter closure has a sharper
    // opposite-polarity edge. Both lobes have equal area (no DC step).
    var slope = 0, aperture = 0;
    if (this.flapAge < this.openTime + this.closeTime) {
      var opening = this.flapAge < this.openTime;
      var t = opening ? this.flapAge / this.openTime : 1 - (this.flapAge - this.openTime) / this.closeTime;
      aperture = t * t * (3 - 2 * t);
      slope = 4 * t * (1 - t) * this.flapStrength * (opening ? this.closeTime / this.openTime : -1);
      this.flapAge += 1 / this.fs;
    }
    var turbulent = this.flapStrength * aperture + Math.abs(slope) * (0.48 + 0.52 * this.exitWet);
    var rasp = this.rasp.run((this.flutterRand() * 2 - 1) * turbulent);
    var pulse = 0.21 * slope + 0.25 * this.flesh.run(slope) + 0.18 * this.cavity.run(slope);
    var leak = 0.42 + 0.58 * p.breathiness;
    return air * (leak + aperture * (1 - leak)) + pulse + rasp * 0.33;
  };

  // Gut rumble: gas pushed through gut loops makes quiet low gurgles, carried by the body path.
  FartEngine.prototype.rumbleSample = function () {
    var p = this.p, fs = this.fs, R = this.rrand;
    if (this.gate) this.rHold = 1; else this.rHold *= this.rHoldD;
    var act = p.rumble * Math.min(1, 0.35 + 0.65 * this.env) * this.rHold * (0.1 + 0.9 * this.G);   // no gas, no gurgle
    if (act < 1e-4 && this.gurgles.length === 0) { this.rumbleLvl *= 0.999; return 0; }
    if (this.gurgles.length < 8 && this.gate && R() < act * 9 / fs) {
      this.gurgles.push({ ph: 0, f: 70 + 210 * R(), df: (R() - 0.35) * 400, a: (0.3 + 0.7 * R()) * act * 900,
        d: Math.exp(-1 / ((0.03 + 0.1 * R()) * fs)), am: 18 + 20 * R(), aph: 0 });
    }
    var y = 0;
    for (var g = this.gurgles.length - 1; g >= 0; g--) {
      var q = this.gurgles[g];
      q.ph += q.f / fs; if (q.ph > 1) q.ph -= 1;
      q.aph += q.am / fs; if (q.aph > 1) q.aph -= 1;
      q.f = Math.max(40, q.f + q.df / fs);
      y += Math.sin(TWO_PI * q.ph) * q.a * (0.55 + 0.45 * Math.sin(TWO_PI * q.aph));
      q.a *= q.d;
      if (q.a < 0.5) this.gurgles.splice(g, 1);
    }
    // churning background
    this.rnZ += ((R() * 2 - 1) - this.rnZ) * 0.02; this.rnZ2 += (this.rnZ - this.rnZ2) * 0.02;
    y += this.rnZ2 * act * 2500;
    this.rumbleLvl += (Math.abs(y) - this.rumbleLvl) * 0.001;
    return y;
  };

  // v3 signal chain after the vent: muffling, body-borne path, seat, listener, room. Writes this.oL / this.oR.
  FartEngine.prototype.envSample = function (air, bsum) {
    var seat = this.seat, m;
    for (m = 0; m < 4; m++) air = this.mf[m].run(air);
    air = air * this.muffleGain + bsum;
    // body-borne sound: tissue mass on tissue spring, low-passed below ~200 Hz
    var bIn = this.bodyAcc / this.os; this.bodyAcc = 0;
    bIn += this.rumbleSample();
    var body = this.bLp2.run(this.bLp.run(this.bRes.run(this.bHp.run(bIn)))) * this.bodyGain;
    this.oB = body;
    // seat: the gas escapes past the seat edge, and the seat is a sounding board for body vibration
    if (seat !== null) {
      var drv = body + air * seat.airDrive, sm = 0;
      for (m = 0; m < 4; m++) if (this.sModeG[m] !== 0) sm += this.sModes[m].run(drv) * this.sModeG[m];
      air = this.sAir2.run(this.sAir1.run(air)) * seat.air[1];
      body += sm * 0.25;
    }
    if (this.drops.length > 0 || this.tickEnv > 0) air += this.dropSample();
    if (this.plopOn || this.plopTimer > 0) air += this.plopSample();
    // listener: directivity (body shadow) on the airborne part, then distance and air absorption
    this.dirZ += (air - this.dirZ) * this.dirA; this.dirZ2 += (this.dirZ - this.dirZ2) * this.dirA;
    var direct = this.dirZ2 * this.dirG + body;
    this.airZ += (direct - this.airZ) * this.airA; this.airZ2 += (this.airZ - this.airZ2) * this.airA;
    direct = this.airZ2 * this.distG;
    // stereo placement: level panning plus a small interaural delay on the far ear
    var itdB = this.itdBuf, ip = this.itdPos;
    itdB[ip] = direct;
    var late = itdB[(ip - this.itd + 64) & 63];
    this.itdPos = (ip + 1) & 63;
    this.oL = late * this.panL; this.oR = direct * this.panR; this.oW = 0;
    if (this.room !== null) this.roomSample((air + body) * 0.5);
  };

  // Room: early reflections plus a 4-line feedback delay network (Hadamard mixing, damped loops).
  FartEngine.prototype.roomSample = function (rin) {
    var N = this.dlyN, ep = this.erPos, erb = this.erBuf, m;
    erb[ep] = rin;
    var eL = 0, eR = 0, taps = this.erTaps;
    for (m = 0; m < taps.length; m++) {
      var i1 = ep - taps[m][0], i2 = ep - taps[m][1];
      eL += erb[i1 < 0 ? i1 + N : i1] * taps[m][2]; eR += erb[i2 < 0 ? i2 + N : i2] * taps[m][2];
    }
    this.erPos = ep + 1 < N ? ep + 1 : 0;
    var fp = this.fdnPos, F = this.fdn, Z = this.fdnZ, fa = this.fdnA, G = this.fdnG, Ln = this.fdnLen;
    for (m = 0; m < 4; m++) {
      var j = fp - Ln[m]; if (j < 0) j += N;
      var zz = Z[m] + (F[m][j] * G[m] - Z[m]) * fa;
      Z[m] = (zz > 1e-15 || zz < -1e-15) ? zz : 0;
    }
    var h0 = Z[0] + Z[1] + Z[2] + Z[3], h1 = Z[0] - Z[1] + Z[2] - Z[3], h2 = Z[0] + Z[1] - Z[2] - Z[3], h3 = Z[0] - Z[1] - Z[2] + Z[3];
    var inj = rin * 0.3 + (eL + eR) * 0.2;
    F[0][fp] = inj + 0.5 * h0; F[1][fp] = inj + 0.5 * h1; F[2][fp] = inj + 0.5 * h2; F[3][fp] = inj + 0.5 * h3;
    this.fdnPos = fp + 1 < N ? fp + 1 : 0;
    var wg = this.wetG;
    var wL = (eL + 0.6 * (Z[0] + Z[2])) * wg, wR = (eR + 0.6 * (Z[1] + Z[3])) * wg;
    this.oL += wL; this.oR += wR; this.oW = wL * wL + wR * wR;
  };

  // Bubbles: each rings at its Minnaert frequency with an upward chirp as it detaches; surface bubbles burst with a pop.
  FartEngine.prototype.bubbleSample = function () {
    var fs = this.fs, bsum = 0, bubs = this.bubbles, R = this.rand;
    for (var b = bubs.length - 1; b >= 0; b--) {
      var bb = bubs[b];
      bb.ph += bb.f / fs; if (bb.ph > 1) bb.ph -= 1;
      bb.f = Math.min(0.45 * fs, bb.f + bb.df / fs);
      bsum += Math.sin(TWO_PI * bb.ph) * bb.a;
      bb.a *= bb.d;
      if (bb.burst >= 0 && ++bb.n >= bb.burst) {
        this.popEnv += Math.min(0.08, bb.r * 6) * (0.5 + R());   // the film cap snaps: a short broadband pop
        bubs.splice(b, 1);
      } else if (bb.a < 1e-4) bubs.splice(b, 1);
    }
    if (this.popEnv > 1e-6) { bsum += this.popBp.run(R() * 2 - 1) * this.popEnv; this.popEnv *= this.popD; } else this.popEnv = 0;
    return bsum;
  };

  // Droplets land after their flight time and tick on whatever surface is there (seat, floor, fabric, bath water).
  FartEngine.prototype.dropSample = function () {
    var d = this.drops, y = 0;
    for (var k = d.length - 2; k >= 0; k -= 2) {
      if (--d[k] <= 0) {
        var a = d[k + 1];
        if (this.surfMode === 'bathtub') this.spawnBubble(0.0006 + 0.001 * this.rand(), 0.01 * a);
        this.tickEnv += 0.05 * a * this.tickG; this.tickSum += a * this.tickG;
        d.splice(k, 2);
      }
    }
    if (this.tickEnv > 1e-6) { y = this.tickBp.run(this.rand() * 2 - 1) * this.tickEnv; this.tickEnv *= this.tickD; } else this.tickEnv = 0;
    return y;
  };

  // Renders n samples. Mono callers pass one buffer (gets the L/R average); stereo callers pass two.
  FartEngine.prototype.process = function (out, n, outR) {
    var p = this.p, vol = p.volume;
    var sumSq = 0, peakX = 0, sumU = 0, sumB = 0, sumW = 0;
    var outGain = this.outGain || 0.9;
    var fs = this.fs;
    for (var i = 0; i < n; i++) {
      // slow physics refresh on a fixed 16-sample grid, independent of the host block size
      if (--this.dynCount <= 0) { this.dynCount = 16; this.updateDynamics(16 / fs); }
      var s = 0;
      for (var o = 0; o < this.os; o++) s = this.decim2.run(this.decim.run(this.tick()));
      var amin = this.a1 < this.a2 ? this.a1 : this.a2;
      if (amin > peakX) peakX = amin;
      sumU += this.U;
      var bsum = this.bubbles.length > 0 || this.popEnv > 1e-6 ? this.bubbleSample() : 0;
      this.envSample(this.flutterSample(s * outGain), bsum);
      var yL = this.oL, yR = this.oR;
      sumB += this.oB * this.oB; sumW += this.oW;
      yL = this.dcHp.run(yL) * (vol * 2);
      yR = this.dcHpR.run(yR) * (vol * 2);
      if (!(yL === yL) || !isFinite(yL) || !(yR === yR) || !isFinite(yR)) { yL = yR = 0; this.reset(); }
      var ay = Math.max(Math.abs(yL), Math.abs(yR));
      if (ay > this.limEnv) this.limEnv = ay; else this.limEnv += (ay - this.limEnv) * 0.0004;
      var g = this.limEnv > 0.7 ? 0.7 / this.limEnv : 1;
      yL = 0.9 * Math.tanh(yL * g / 0.9); yR = 0.9 * Math.tanh(yR * g / 0.9);
      if (Math.abs(yL) < 1e-12) yL = 0;
      if (Math.abs(yR) < 1e-12) yR = 0;
      if (outR) { out[i] = yL; outR[i] = yR; } else out[i] = 0.5 * (yL + yR);
      sumSq += 0.5 * (yL * yL + yR * yR);
      if (this.recording) {
        if (this.recLen < this.recMax) { this.rec[this.recLen] = yL; this.recR[this.recLen] = yR; this.recLen++; }
        if (!this.gate) {
          if (ay < 0.0005 && this.env < 0.001 && this.tailLeft <= 0 && !this.plopOn && !(this.plopTimer > 0) && this.bubbles.length === 0 && this.drops.length === 0) this.recQuiet++; else this.recQuiet = 0;
          if (this.recQuiet > fs * 0.15) { this.recording = false; this.recDone = true; }
        }
        if (this.recLen >= this.recMax) { this.recording = false; this.recDone = true; }
      }
    }
    // flush tiny values (denormal guard) in slow states
    for (var q = 0; q < NSEC; q++) {
      if (Math.abs(this.tp[q]) < 1e-15) this.tp[q] = 0;
      if (Math.abs(this.tu[q]) < 1e-18) this.tu[q] = 0;
      if (Math.abs(this.wv[q]) < 1e-18) this.wv[q] = 0;
      if (Math.abs(this.wd[q]) < 1e-18) this.wd[q] = 0;
    }
    if (Math.abs(this.vc) < 1e-15) this.vc = 0;
    if (Math.abs(this.sl) < 1e-12) this.sl = 0;
    if (Math.abs(this.slv) < 1e-12) this.slv = 0;
    if (Math.abs(this.dirZ) < 1e-15) this.dirZ = 0;
    if (Math.abs(this.dirZ2) < 1e-15) this.dirZ2 = 0;
    if (Math.abs(this.airZ) < 1e-15) this.airZ = 0;
    if (Math.abs(this.airZ2) < 1e-15) this.airZ2 = 0;
    if (Math.abs(this.absZ) < 1e-15) this.absZ = 0;
    if (Math.abs(this.pmZ) < 1e-15) this.pmZ = 0;
    var rms = Math.sqrt(sumSq / Math.max(n, 1));
    this.level += (rms - this.level) * 0.5;
    this.bodyLvl += (Math.sqrt(sumB / Math.max(n, 1)) - this.bodyLvl) * 0.5;
    this.wetLvl += (Math.sqrt(sumW / Math.max(n, 1)) - this.wetLvl) * 0.5;
    var v = this.vis, Lw = this.Lw;
    v.x = Math.max(0, Math.min(1, peakX / (Lw * 0.0025)));
    v.flow = Math.max(0, Math.min(1, (sumU / n) * 3500));
    v.pressure = Math.min(1, Math.max(0, this.Pp) / 3800);
    v.level = Math.min(1, this.level * 4);
    v.bubbles = this.bubbles.length;
    v.hiss = Math.min(1, this.hiss / 40);
    v.gate = this.gate ? 1 : 0;
    v.gas = this.G;
    v.gasMl = gasMl(p.gas) * this.G;
    v.clench = this.clenchS;
    var sc = 1 / (Lw * 0.003);
    v.x1 = Math.max(-0.5, Math.min(1, (2 * this.x0 + this.x1L + this.x1R) * Lw * sc));
    v.x2 = Math.max(-0.5, Math.min(1, (2 * this.x0 + this.x2L + this.x2R) * Lw * sc));
    v.tube = [0, 0, 0, 0];
    for (q = 0; q < NSEC; q++) v.tube[q] = Math.max(0, Math.min(1, this.wd[q] * 300 + this.tp[q] / 4000));
    v.asym = this.jit.asym;
    v.cheek = p.cheek;
    v.wet = p.wetness;
    v.muffle = this.muffleMode;
    v.cheekGap = Math.max(-0.3, Math.min(1, (this.xcRest + this.xc) / 0.006));
    v.body = Math.min(1, this.bodyLvl * 8);
    v.rumble = Math.min(1, this.rumbleLvl / 120);
    v.wetLevel = Math.min(1, this.wetLvl * 8);
    v.seat = this.seatMode; v.room = this.roomMode; v.distance = p.distance; v.angle = p.angle;
    v.thick = p.thickness;
    v.liquid = Math.min(1, this.Lq * this.VlMl / 30);      // depth of the rectal pool for drawing
    v.slosh = this.sl;
    v.film = Math.min(1, (this.filmA + this.filmB) / 2);
    v.ruptures = this.ruptures;
    v.bubTotal = this.bubTotal; v.bubR = this.bubLastR;
    v.dropTotal = this.dropTotal;
    v.tail = this.tailLeft > 0 ? 1 : 0;
    v.exitWet = this.exitWet;
    v.mass = this.plugOn ? this.plugDn : 0;
    v.plugS = this.plugS; v.plugPassed = this.plugPassed; v.plugOb = this.plugOb; v.plugD = this.plugD; v.plugSin = this.plugSin;
    v.plopTotal = this.plopTotal; v.plopSurf = this.plopSurf; v.plopPending = this.plopTimer > 0;
    return out;
  };

  FartEngine.prototype.reset = function () {
    this.x1L = this.v1L = this.x2L = this.v2L = this.x1R = this.v1R = this.x2R = this.v2R = 0;
    this.U = 0; this.Pc = 0; this.Uo = 0; this.UoPrev = 0; this.limEnv = 0;
    this.Pp = 0; this.u0 = 0; this.wallVelPrev = 0; this.absZ = 0;
    this.xc = 0; this.vc = 0; this.bodyAcc = 0; this.dirZ = this.dirZ2 = this.airZ = this.airZ2 = 0;
    for (var q = 0; q < NSEC; q++) { this.tp[q] = 0; this.tu[q] = 0; this.wv[q] = 0; this.wd[q] = 0; }
    var fl = [this.decim, this.decim2, this.noiseLp, this.wallLp, this.dcHp, this.dcHpR, this.bHp, this.bRes, this.bLp, this.bLp2, this.sAir1, this.sAir2].concat(this.mf, this.sModes);
    for (var i = 0; i < fl.length; i++) { fl[i].z1 = 0; fl[i].z2 = 0; }
    this.erBuf.fill(0); this.itdBuf.fill(0); for (i = 0; i < 4; i++) { this.fdn[i].fill(0); this.fdnZ[i] = 0; }
    this.bubbles.length = 0; this.gurgles.length = 0; this.drops.length = 0;
    this.smack = 0; this.sprayEnv = 0; this.popEnv = 0; this.tickEnv = 0; this.tailP = 0; this.tailLeft = 0; this.sl = 0; this.slv = 0;
    this.filmA = this.filmB = 0;
    this.pmZ = 0; this.plopOn = false; this.plopTimer = -1;
    this.jet = this.fill = this.capacity = this.bathFill = this.bathCapacity = this.slack = 0;
    this.flapAge = this.openTime = this.closeTime = this.flapStrength = 0;
    var fl2 = [this.flesh, this.cavity, this.rasp, this.smackBp, this.sprayBp, this.tickBp, this.popBp, this.plugNz, this.plopBp, this.plopLp];
    for (var k = 0; k < fl2.length; k++) { fl2[k].z1 = 0; fl2[k].z2 = 0; }
  };

  // Returns the last toot as [left, right] Float32Arrays (null if none).
  FartEngine.prototype.takeRecording = function () {
    if (!this.rec || this.recLen === 0) return null;
    var r = [this.rec.slice(0, this.recLen), this.recR.slice(0, this.recLen)];
    this.recDone = false;
    return r;
  };

  // Offline render: one toot of the given params. Returns { samples (mono mix), left, right, engine }.
  function renderToot(params, sampleRate, seed, opts) {
    opts = opts || {};
    var fs = sampleRate || 48000;
    var e = new FartEngine(fs, seed || 1);
    e.setParams(params);
    var dur = (params.duration != null ? params.duration : DEFAULTS.duration);
    var total = Math.floor(fs * (dur + (opts.tail != null ? opts.tail : 1.2)));
    var left = new Float32Array(total), right = new Float32Array(total), out = new Float32Array(total);
    var block = 128, bl = new Float32Array(block), br = new Float32Array(block);
    e.noteOn();
    for (var i = 0; i < total; i += block) {
      if (i >= dur * fs && e.gate) e.noteOff();
      if (opts.onBlock) opts.onBlock(e, i / fs);
      e.process(bl, block, br);
      var nn = Math.min(block, total - i);
      left.set(bl.subarray(0, nn), i); right.set(br.subarray(0, nn), i);
    }
    for (i = 0; i < total; i++) out[i] = 0.5 * (left[i] + right[i]);
    return { samples: out, left: left, right: right, engine: e };
  }

  // 16-bit PCM WAV; pass a second array for stereo.
  function encodeWav(samples, fs, right) {
    var ch = right ? 2 : 1, n = samples.length, bytes = n * 2 * ch;
    var buf = new ArrayBuffer(44 + bytes), d = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); d.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
    d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true);
    d.setUint32(24, fs, true); d.setUint32(28, fs * 2 * ch, true); d.setUint16(32, 2 * ch, true); d.setUint16(34, 16, true);
    str(36, 'data'); d.setUint32(40, bytes, true);
    var o = 44;
    for (var i = 0; i < n; i++) {
      for (var c = 0; c < ch; c++) {
        var s = Math.max(-1, Math.min(1, c ? right[i] : samples[i]));
        d.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7FFF, true); o += 2;
      }
    }
    return buf;
  }

  return { VERSION: VERSION, gasMl: gasMl, FartEngine: FartEngine, PRESETS: PRESETS, DEFAULTS: DEFAULTS, ENV_KEYS: ENV_KEYS, SEATS: SEATS, ROOMS: ROOMS, renderToot: renderToot, encodeWav: encodeWav, Biquad: Biquad };
}
var lib = createFartLib();
lib.createFartLib = createFartLib;
if (typeof module !== 'undefined' && module.exports) module.exports = lib;
else root.FartLib = lib;
})(typeof self !== 'undefined' ? self : this);
