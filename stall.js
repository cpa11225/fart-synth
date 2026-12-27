// The stall is one 288 × 148 pixel scene. Its tile layer stays in CSS; only
// the floating sprite, flies and liquid need repainting.
function createStall(canvas) {
  'use strict';
  var c = canvas.getContext('2d');
  var monster = new Image();
  monster.src = 'art/stinker.png';
  c.imageSmoothingEnabled = false;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var spray = [], lastTime = 0, lastDrops = 0, lastBubbles = 0;
  var lime = '#c6fb44', green = '#7ed728', dark = '#181325';

  function rect(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function fly(x, y, wings) {
    rect(x - 2, y - 1, 5, 3, dark);
    rect(x + 1, y, 1, 1, '#ff6978');
    rect(x - 3, y - wings, 3, 2, '#c2b2de');
    rect(x + 1, y - wings, 2, 2, '#e4dbff');
    rect(x - 1, y + 2, 1, 1, dark);
  }
  function bubble(x, y, size, color) {
    rect(x - size, y - size + 1, 1, size * 2 - 1, color);
    rect(x + size, y - size + 1, 1, size * 2 - 1, color);
    rect(x - size + 1, y - size, size * 2 - 1, 1, color);
    rect(x - size + 1, y + size, size * 2 - 1, 1, color);
    rect(x - size + 1, y - size + 1, 1, 1, '#e8ff9c');
  }
  function splash(amount, thickness, bath) {
    for (var i = 0; i < amount && spray.length < 75; i++) {
      var dir = Math.random() > 0.5 ? 1 : -1;
      spray.push({
        x: 144 + dir * Math.random() * 28, y: 96,
        vx: dir * (12 + Math.random() * 85), vy: -65 - Math.random() * 136,
        size: 1 + Math.round(Math.random() * (1 + 2 * thickness)),
        foam: bath || Math.random() > 0.7
      });
    }
  }
  return function draw(time, level, vis, params, clench) {
    if (!monster.naturalWidth) return;
    var still = reduceMotion.matches;
    if (still && lastTime && !level) return;
    var dt = Math.min(0.06, (time - lastTime) / 1000);
    lastTime = time;
    var t = still ? 0 : time / 1000;
    var energy = still ? 0 : Math.min(1, level * 1.6);
    c.clearRect(0, 0, canvas.width, canvas.height);

    // Vapour trails, tiny suspended bubbles and the occasional drip.
    for (var i = 0; i < 3; i++) {
      var start = [82, 204, 196][i], y = [67, 73, 34][i];
      for (var j = 0; j < 11; j++) {
        var x = start + Math.sin(t * 2 + i + j * 0.6) * (2 + energy);
        rect(x, y - 2 * j, 2, 2, j < 7 ? '#98e439a0' : '#b3f94866');
      }
    }
    for (i = 0; i < 13; i++) {
      var a = (t * 0.24 + i * 0.31) % 1;
      var side = i % 2 ? 1 : -1;
      x = 144 + side * (42 + (17 * i) % 40) + 4 * Math.sin(i + t);
      y = 98 - a * 92;
      c.globalAlpha = Math.min(1, a * 6, (1 - a) * 5);
      if (i % 3 === 0) bubble(x, y, 2 + i % 2, green);
      else rect(x, y, 2, 2, lime);
    }
    c.globalAlpha = 1;
    for (i = 0; i < 3; i++) {
      a = (t * 0.46 + i * 0.39) % 1;
      if (a < 0.5) {
        x = [23, 122, 266][i]; y = [50, 120, 48][i];
        rect(x, y + a * a * (i === 1 ? 50 : 280), 2, 3, green);
      }
    }

    var squeeze = Math.max(0, clench);
    var w = Math.round(118 + energy * 19 - squeeze * 20);
    var h = Math.round(80 - energy * 7 + squeeze * 5);
    var shake = Math.sin(t * 47) * energy * 4;
    y = Math.round(9 + Math.sin(t * 2.7) * 2 + shake - energy * 4);
    x = Math.round(144 - w / 2 + shake);
    c.drawImage(monster, x, y, w, h);
    fly(70 + Math.sin(t * 3) * 10, 29 + Math.sin(t * 5) * 6, Math.sin(t * 42) > 0 ? 2 : 4);
    fly(211 + Math.sin(t * 4) * 7, 91 + Math.cos(t * 3) * 8, Math.sin(t * 36) > 0 ? 3 : 1);

    var drops = vis.dropTotal || 0, bubbles = vis.bubTotal || 0;
    if (energy > 0.02) {
      var impacts = Math.max(0, drops - lastDrops) + Math.max(0, bubbles - lastBubbles);
      splash(Math.min(5, impacts), params.thickness, params.muffle === 'bathtub');
    }
    lastDrops = drops; lastBubbles = bubbles;
    for (i = spray.length - 1; i >= 0; i--) {
      var q = spray[i];
      q.x += dt * q.vx;
      q.y += dt * q.vy;
      q.vy += dt * (q.foam ? 55 : 290);
      if (q.y < 0 || q.y > 134 || q.x < 0 || q.x > 288) {
        spray.splice(i, 1);
      } else if (q.foam) bubble(q.x, q.y, q.size, '#9adcff');
      else {
        rect(q.x, q.y, q.size, q.size + 1, green);
        rect(q.x, q.y, 1, 1, '#f7ff94');
      }
    }
  };
}
