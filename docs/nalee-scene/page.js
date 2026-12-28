/* Pictures for the explainer. The drawing itself comes from engine.js. */
{
  const $ = (id) => document.getElementById(id);
  const S = 1080;
  const INK = '#33151b',
    RED = '#c23a49',
    BLUE = '#2c5fab';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** Size a canvas for the screen and return a context in logical units. */
  function fit(canvas, w, h) {
    const px = Math.max(
      1,
      Math.round((canvas.clientWidth || 600) * Math.min(devicePixelRatio || 1, 2)),
    );
    canvas.width = px;
    canvas.height = Math.round((px * h) / w);
    const c = canvas.getContext('2d');
    c.scale(px / w, px / w);
    c.lineCap = c.lineJoin = 'round';
    c.fillStyle = PAPER;
    c.fillRect(0, 0, w, h);
    return c;
  }

  function arrow(c, x, y, dx, dy, color, width) {
    const l = Math.hypot(dx, dy);
    if (l < width) return;
    const ux = dx / l,
      uy = dy / l,
      head = width * 3;
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + dx - ux * head, y + dy - uy * head);
    c.stroke();
    c.beginPath();
    c.moveTo(x + dx, y + dy);
    c.lineTo(x + dx - ux * head - uy * head * 0.7, y + dy - uy * head + ux * head * 0.7);
    c.lineTo(x + dx - ux * head + uy * head * 0.7, y + dy - uy * head - ux * head * 0.7);
    c.fill();
  }

  // ---- The sketch's own field, at the grid points ----
  const raw = atob(FIELD);
  const field = {
    w: S,
    h: S,
    fx: new Float32Array(S * S),
    fy: new Float32Array(S * S),
    light: new Float32Array(S * S),
    id: new Uint8Array(S * S),
  };
  for (let j = 0; j < 108; j++)
    for (let i = 0; i < 108; i++) {
      const k = (j * 108 + i) * 4,
        d = (j * 10 + 5) * S + i * 10 + 5;
      field.fx[d] = (raw.charCodeAt(k) / 255) * 2 - 1;
      field.fy[d] = (raw.charCodeAt(k + 1) / 255) * 2 - 1;
      field.light[d] = raw.charCodeAt(k + 2) / 255;
      field.id[d] = raw.charCodeAt(k + 3);
    }
  const { nodes, lines } = buildLines(field);
  const total = lines.reduce((n, l) => n + l.nodes.length, 0);
  const shade = new Image();

  function strokes(c, list, even) {
    weightOverride = even || 0;
    for (const l of list) drawLine(c, l);
    weightOverride = 0;
  }

  function ticks(c, alpha, every) {
    c.globalAlpha = alpha;
    c.lineWidth = every * 1.7;
    c.strokeStyle = RED;
    c.beginPath();
    for (let j = 1; j < 108; j += every)
      for (let i = 1; i < 108; i += every) {
        const s = sample(field, i * 10 + 5, j * 10 + 5);
        if (!s) continue;
        const r = every * 3.6;
        c.moveTo(s.x - s.fx * r, s.y - s.fy * r);
        c.lineTo(s.x + s.fx * r, s.y + s.fy * r);
      }
    c.stroke();
    c.globalAlpha = 1;
  }

  function dots(c, alpha) {
    c.globalAlpha = alpha;
    c.fillStyle = INK;
    for (const n of nodes) c.fillRect(n.x - 1.4, n.y - 1.4, 2.8, 2.8);
    c.globalAlpha = 1;
  }

  // ---- Hero: one slider from shading to finished drawing ----
  const STAGES = [
    { name: 'Light', at: 0, say: 'A small 3D scene is ray marched. Nothing is drawn yet.' },
    { name: 'Direction', at: 200, say: 'Every surface gets a direction to be hatched in.' },
    {
      name: 'Grid',
      at: 350,
      say: 'A square grid is laid on top, left empty where the light is brightest.',
    },
    { name: 'Walkers', at: 500, say: '' },
    {
      name: 'Weight',
      at: 1000,
      say: 'Shaded parts of each line get thicker, and the forms appear.',
    },
  ];
  const WALK0 = 450,
    WALK1 = 860;
  $('stages').innerHTML = STAGES.map((s, i) => `<button data-i="${i}">${s.name}</button>`).join('');
  const grown = document.createElement('canvas');
  const full = document.createElement('canvas');
  let grownCount = 0,
    fullReady = 0;

  function layer(canvas, px) {
    canvas.width = canvas.height = px;
    const c = canvas.getContext('2d');
    c.scale(px / S, px / S);
    c.lineCap = c.lineJoin = 'round';
    return c;
  }

  /** The part of a line its walker has laid after n points: ahead first, then back from the start. */
  function partOf(l, n) {
    const ahead = Math.min(n, l.nodes.length - l.start);
    const behind = Math.max(0, n - ahead);
    return { nodes: l.nodes.slice(l.start - behind, l.start + ahead), color: l.color };
  }

  const THIN = 3.4;
  function hero() {
    const t = +$('story').value;
    const c = fit($('hero'), S, S);
    const px = $('hero').width;
    const stage = t < 120 ? 0 : t < 290 ? 1 : t < WALK0 ? 2 : t <= WALK1 ? 3 : 4;
    document
      .querySelectorAll('#stages button')
      .forEach((b, i) => b.setAttribute('aria-pressed', i === stage));
    const ramp = (a, b) => clamp((t - a) / (b - a), 0, 1);
    const shadeA = 1 - 0.65 * ramp(80, 180) - 0.35 * ramp(290, 420);
    if (shadeA > 0 && shade.complete) {
      c.globalAlpha = shadeA;
      c.drawImage(shade, 0, 0, S, S);
      c.globalAlpha = 1;
    }
    if (t < 420) ticks(c, ramp(80, 180) * (1 - ramp(300, 420)), 2);
    if (t > 290 && t < 1000) dots(c, ramp(290, 380) * (1 - ramp(WALK1, 900)) * 0.5);

    const want = Math.round(total * ramp(WALK0, WALK1));
    if (want > 0) {
      if (grown.width !== px || grownCount > want) {
        layer(grown, px);
        grownCount = 0;
        grown.done = 0;
      }
      const g = grown.getContext('2d');
      while (grown.done < lines.length && grownCount + lines[grown.done].nodes.length <= want) {
        strokes(g, [lines[grown.done]], THIN);
        grownCount += lines[grown.done].nodes.length;
        grown.done++;
      }
      const wipe = S * ramp(WALK1 + 20, 1000);
      c.save();
      c.beginPath();
      c.rect(wipe, 0, S, S);
      c.clip();
      c.drawImage(grown, 0, 0, S, S);
      const l = lines[grown.done];
      if (l && want > grownCount) {
        const part = partOf(l, want - grownCount);
        strokes(c, [part], THIN);
        const tip =
          want - grownCount > l.nodes.length - l.start
            ? part.nodes[0]
            : part.nodes[part.nodes.length - 1];
        c.fillStyle = INK;
        c.beginPath();
        c.arc(tip.x, tip.y, 8, 0, 7);
        c.fill();
      }
      c.restore();
      if (wipe > 0) {
        if (fullReady !== px) {
          strokes(layer(full, px), lines);
          fullReady = px;
        }
        c.save();
        c.beginPath();
        c.rect(0, 0, wipe, S);
        c.clip();
        c.drawImage(full, 0, 0, S, S);
        c.restore();
        if (wipe < S) {
          c.fillStyle = INK;
          c.fillRect(wipe - 1.5, 0, 3, S);
        }
      }
    }
    $('say').textContent =
      stage === 3
        ? `Walkers follow the direction from point to point, one at a time. ${Math.min(grown.done || 0, lines.length)} of ${lines.length} lines are down.`
        : STAGES[stage].say;
  }

  let run = 0;
  function stopStory() {
    cancelAnimationFrame(run);
    run = 0;
    $('play').textContent = 'Play from the start';
  }
  $('play').onclick = () => {
    if (run) return stopStory();
    $('play').textContent = 'Pause';
    const from = performance.now();
    const go = (now) => {
      const t = ((now - from) / 14000) * 1000;
      $('story').value = Math.min(1000, t);
      hero();
      if (t < 1000) run = requestAnimationFrame(go);
      else stopStory();
    };
    run = requestAnimationFrame(go);
  };
  $('story').oninput = () => {
    stopStory();
    hero();
  };
  $('stages').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    stopStory();
    $('story').value = [0, 200, 420, 700, 1000][b.dataset.i];
    hero();
  };

  // ---- Probe: the shader's scene in JavaScript, for one ray at a time ----
  const V = {
    add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    unit: (a) => {
      const l = Math.hypot(...a) || 1;
      return a.map((v) => v / l);
    },
  };
  const spin = (x, y, a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return [c * x - s * y, s * x + c * y];
  };
  function dist(p) {
    let d = p[1];
    d = Math.min(d, Math.hypot(p[0] + 0.95, p[1] - 0.8, p[2] - 0.15) - 0.8);
    const [qx, qy] = spin(p[0] - 1.05, p[1] - 0.3, 0.3);
    d = Math.min(d, Math.hypot(Math.hypot(qx, p[2] - 0.55) - 0.58, qy) - 0.22);
    const [bx, bz] = spin(p[0] - 0.35, p[2] + 1.35, 0.65);
    const q = [Math.abs(bx) - 0.44, Math.abs(p[1] - 0.6) - 0.54, Math.abs(bz) - 0.44];
    return Math.min(
      d,
      Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0) - 0.06,
    );
  }
  const CAM = 0.35,
    TA = [0, 0.55, 0],
    RO = V.add(TA, [Math.sin(CAM) * 5.2, 2.6, Math.cos(CAM) * 5.2]);
  const CW = V.unit(V.add(TA, RO, -1)),
    CU = V.unit(V.cross(CW, [0, 1, 0])),
    CV = V.cross(CU, CW);
  function project(p) {
    const q = V.add(p, RO, -1),
      z = V.dot(q, CW);
    return [(S / 2) * (1 + (2.2 * V.dot(q, CU)) / z), (S / 2) * (1 - (2.2 * V.dot(q, CV)) / z)];
  }
  function hitAt(x, y) {
    const u = (2 * x - S) / S,
      v = (S - 2 * y) / S;
    const rd = V.unit(CW.map((w, i) => u * CU[i] + v * CV[i] + 2.2 * w));
    let t = 0;
    for (let i = 0; i < 256; i++) {
      const p = V.add(RO, rd, t),
        d = dist(p);
      if (d < 0.0004 * t) {
        const e = 0.0005;
        return {
          p,
          n: V.unit(
            [0, 1, 2].map((k) => {
              const a = [0, 0, 0];
              a[k] = e;
              return dist(V.add(p, a)) - dist(V.add(p, a, -1));
            }),
          ),
        };
      }
      t += d;
      if (t > 16) return null;
    }
    return null;
  }
  const AXIS = V.unit([0.35, 1, 0.25]);
  const SPOTS = { Sphere: [285, 520], Ring: [640, 760], Box: [710, 460], Ground: [330, 860] };
  let spot = SPOTS.Sphere;
  function probe() {
    const hit = hitAt(...spot);
    if (!hit) return;
    const c = fit($('probe'), S, S);
    if (shade.complete) {
      c.globalAlpha = 0.8;
      c.drawImage(shade, 0, 0, S, S);
      c.globalAlpha = 1;
    }
    const f = V.unit(V.cross(hit.n, AXIS)),
      g = V.cross(hit.n, f);
    const [x, y] = project(hit.p);
    const at = (v, k) => {
      const e = project(V.add(hit.p, v, k));
      return [e[0] - x, e[1] - y];
    };
    c.beginPath();
    for (let a = 0; a < 64; a++) {
      const e = project(
        V.add(
          V.add(hit.p, f, 0.5 * Math.cos((a / 32) * Math.PI)),
          g,
          0.5 * Math.sin((a / 32) * Math.PI),
        ),
      );
      c.lineTo(...e);
    }
    c.closePath();
    c.fillStyle = '#efedf6cc';
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.stroke();
    arrow(c, x, y, ...at(AXIS, 0.75), INK, 9);
    arrow(c, x, y, ...at(hit.n, 0.75), BLUE, 9);
    arrow(c, x, y, ...at(f, -0.5), RED, 13);
    arrow(c, x, y, ...at(f, 0.5), RED, 13);
    c.fillStyle = INK;
    c.beginPath();
    c.arc(x, y, 13, 0, 7);
    c.fill();
  }
  $('spots').innerHTML = Object.keys(SPOTS)
    .map((k) => `<button>${k}</button>`)
    .join('');
  $('spots').onclick = (e) => {
    const s = SPOTS[e.target.textContent];
    if (s) {
      spot = s;
      probe();
    }
  };
  const aim = (e) => {
    const r = $('probe').getBoundingClientRect();
    const s = [
      clamp((e.clientX - r.left) / r.width, 0, 1) * S,
      clamp((e.clientY - r.top) / r.height, 0, 1) * S,
    ];
    if (hitAt(...s)) {
      spot = s;
      probe();
    }
  };
  $('probe').onpointerdown = (e) => {
    $('probe').setPointerCapture(e.pointerId);
    aim(e);
  };
  $('probe').onpointermove = (e) => {
    if (e.buttons || e.pointerType === 'mouse') aim(e);
  };

  // ---- Close-ups in grid units ----
  const FORM = ['', '#8d8398', '#4982cf', '#d2515e', '#a75154'];
  function closeUp(canvas, x, y, w, h, shadeAlpha) {
    const c = fit(canvas, w, h);
    c.translate(-x, -y);
    if (shade.complete) {
      c.globalAlpha = shadeAlpha;
      c.drawImage(shade, 0, 0, S, S);
      c.globalAlpha = 1;
    }
    return c;
  }
  const inside = (n, x, y, w, h) =>
    n.x > x - 10 && n.y > y - 10 && n.x < x + w + 10 && n.y < y + h + 10;

  function grid() {
    const box = [400, 330, 260, 220];
    const c = closeUp($('grid'), ...box, 0.45);
    const near = nodes.filter((n) => inside(n, ...box));
    c.lineWidth = 1.5;
    for (const n of near) {
      c.strokeStyle = FORM[n.id];
      for (const w of n.ways)
        if (nodes[w].x > n.x || nodes[w].y > n.y) {
          c.beginPath();
          c.moveTo(n.x, n.y);
          c.lineTo(nodes[w].x, nodes[w].y);
          c.stroke();
        }
    }
    for (const n of near) {
      c.fillStyle = FORM[n.id];
      c.beginPath();
      c.arc(n.x, n.y, 2.6, 0, 7);
      c.fill();
    }
  }

  // ---- One real walker ----
  const W = 32;
  const hero1 = lines[W];
  const log = [
    ...hero1.logA.map((s) => ({ ...s, half: 0 })),
    ...hero1.logB.map((s) => ({ ...s, half: 1 })),
  ];
  const earlier = lines.slice(0, W);
  const xs = hero1.nodes.map((n) => n.x),
    ys = hero1.nodes.map((n) => n.y);
  const crop = [
    Math.min(...xs) - 25,
    Math.min(...ys) - 25,
    Math.max(...xs) - Math.min(...xs) + 50,
    Math.max(...ys) - Math.min(...ys) + 50,
  ];
  const usedBefore = new Set(earlier.flatMap((l) => l.nodes));

  function trail(i) {
    const a = [hero1.nodes[hero1.start]],
      b = [];
    for (let k = 0; k < i; k++) if (log[k].to) (log[k].half ? b : a).push(log[k].to);
    return { nodes: [...b.reverse(), ...a], color: '#d2515e' };
  }

  function drawStep(canvas, box, i, next = 0) {
    const c = closeUp(canvas, ...box, 0);
    const s = log[i];
    strokes(
      c,
      earlier
        .filter((l) => l.nodes.some((n) => inside(n, ...box)))
        .map((l) => ({ ...l, color: '#c3bdd0' })),
      4,
    );
    c.fillStyle = '#77708a';
    for (const n of nodes)
      if (inside(n, ...box) && !usedBefore.has(n)) {
        c.beginPath();
        c.arc(n.x, n.y, 0.9, 0, 7);
        c.fill();
      }
    if (next) {
      const to = log
        .slice(i, i + next)
        .filter((k) => k.to && k.half === s.half)
        .map((k) => k.to);
      if (to.length) strokes(c, [{ nodes: [s.from, ...to], color: '#eeb0b8' }], 4.4);
    }
    const t = trail(i);
    strokes(c, [t], 4.4);
    c.lineWidth = 0.9;
    for (const n of s.free) {
      c.strokeStyle = INK;
      c.fillStyle = n === s.to ? INK : PAPER;
      c.beginPath();
      c.arc(n.x, n.y, 2.4, 0, 7);
      c.fill();
      c.stroke();
    }
    arrow(c, s.from.x, s.from.y, s.want[0] * 17, s.want[1] * 17, BLUE, 1.7);
    c.fillStyle = INK;
    c.beginPath();
    c.arc(s.from.x, s.from.y, 3.4, 0, 7);
    c.fill();
  }

  const flat = (s) => s.to && Math.abs(s.to.y - s.from.y) < 1;
  /** True if step i changes axis because the point straight on was not free. */
  function dodge(i) {
    const s = log[i],
      p = log[i - 1];
    if (!p?.to || !s.to || flat(p) === flat(s)) return false;
    const x = 2 * p.to.x - p.from.x,
      y = 2 * p.to.y - p.from.y;
    return !s.free.some((n) => n.x === x && n.y === y);
  }
  function because(i) {
    const s = log[i],
      n = `Step ${i + 1} of ${log.length}. `;
    if (s.kind === 'end')
      return (
        n +
        (s.half
          ? 'Boxed in again. The line is finished.'
          : 'Every neighbor is taken, so this end stops. The walker goes back to where it began and sets off the other way.')
      );
    if (s.kind === 'turn')
      return (
        n +
        'Nothing is free ahead. It steps to a free point behind or beside it and reverses, so it now follows the flow backwards.'
      );
    if (s.kind === 'whim')
      return n + 'The way is clear, but there is a 2% chance of turning anyway, and this is it.';
    if (i === 0 || log[i - 1].half !== s.half)
      return n + 'It sets off along the flow, the blue arrow.';
    const p = log[i - 1];
    if (dodge(i))
      return n + 'The point straight on is taken, so it sidesteps and keeps heading with the flow.';
    if (p.to && flat(p) !== flat(s))
      return (
        n +
        'The angle left over from earlier steps tips it onto the other axis. This is what makes the staircase.'
      );
    return (
      n +
      'It takes the free neighbor closest to the flow, and carries the leftover angle into the next step.'
    );
  }
  let at = 0;
  $('step').max = log.length - 1;
  function setStep(i) {
    at = clamp(i, 0, log.length - 1);
    $('step').value = at;
    $('why').textContent = because(at);
    drawStep($('walk'), crop, at);
  }
  let timer = 0,
    hold = 0;
  function halt() {
    clearInterval(timer);
    timer = 0;
    $('wplay').textContent = 'Play';
  }
  $('step').oninput = () => {
    halt();
    setStep(+$('step').value);
  };
  $('next').onclick = () => {
    halt();
    setStep(at + 1);
  };
  $('back').onclick = () => {
    halt();
    setStep(at - 1);
  };
  $('wplay').onclick = () => {
    if (timer) return halt();
    if (at >= log.length - 1) setStep(0);
    $('wplay').textContent = 'Pause';
    $('why').setAttribute('aria-live', 'off');
    timer = setInterval(() => {
      // linger on the moments worth reading
      if (hold > 0) {
        hold--;
        return;
      }
      setStep(at + 1);
      hold = log[at].kind === 'on' ? 0 : 5;
      if (at >= log.length - 1) halt();
    }, 260);
  };

  const stair = log.findIndex(
    (s, i) =>
      i > 3 &&
      s.kind === 'on' &&
      log[i - 1].kind === 'on' &&
      flat(s) !== flat(log[i - 1]) &&
      !dodge(i),
  );
  const MOVES = [
    [stair, 'Staircase', 'to hold an angle'],
    [log.findLastIndex((s) => s.kind === 'turn'), 'U-turn', 'when the way is blocked'],
    [log.findIndex((s) => s.kind === 'end'), 'Stop', 'when boxed in'],
  ];
  $('moves').innerHTML = MOVES.map(
    ([i, a, b]) =>
      `<figure><canvas role="img" aria-label="${a} ${b}"></canvas><figcaption><b>${a}</b> ${b}</figcaption></figure>`,
  ).join('');
  function moves() {
    $('moves')
      .querySelectorAll('canvas')
      .forEach((c, k) => {
        const f = log[MOVES[k][0]].from;
        drawStep(c, [f.x - 45, f.y - 32, 90, 64], MOVES[k][0], 7);
      });
  }

  // ---- Weight ----
  function weights() {
    strokes(fit($('even'), S, S), lines, 4.6);
    strokes(fit($('tone'), S, S), lines);
    const narrow = $('strip').clientWidth < 600,
      count = 12,
      w = 40,
      h = narrow ? 90 : 46;
    const c = fit($('strip'), count * w, h);
    for (let i = 0; i < count; i++) {
      const v = (0.95 * i) / (count - 1),
        g = Math.round(v * 255);
      c.fillStyle = `rgb(${g},${g},${g})`;
      c.fillRect(i * w, 0, w + 0.5, h * 0.4);
      c.strokeStyle = '#a75154';
      c.lineWidth = weight(v) * 1.6;
      c.beginPath();
      c.moveTo(i * w + w / 2, h * 0.4 + 14);
      c.lineTo(i * w + w / 2, h - 8);
      c.stroke();
    }
  }

  // ---- The curved grid, as the sketch built it ----
  const bytes = (b64) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const shorts = (b64) => new Uint16Array(bytes(b64).buffer);
  const signed = (b64) => new Int8Array(bytes(b64).buffer);
  const C = {};
  for (const k of ['x', 'y', 'rows', 'rungs', 'lines', 'lengths', 'starts'])
    C[k] = shorts(CURVE[k]);
  for (const k of ['fx', 'fy']) C[k] = signed(CURVE[k]);
  for (const k of ['light', 'id']) C[k] = bytes(CURVE[k]);
  const bent = Array.from(C.x, (x, i) => ({
    x: x / 50,
    y: C.y[i] / 50,
    fx: C.fx[i] / 127,
    fy: C.fy[i] / 127,
    light: C.light[i] / 255,
    id: C.id[i],
  }));
  let from = 0;
  const bentRows = Array.from(C.rows, (n) => bent.slice(from, (from += n)));
  from = 0;
  const bentLines = Array.from(C.lengths, (n, i) => ({
    nodes: Array.from(C.lines.slice(from, (from += n)), (k) => bent[k]),
    start: C.starts[i],
    color: INKS[CURVE.inks[i]],
  }));

  function rowPath(c, list, color, width) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const row of list) {
      c.moveTo(row[0].x, row[0].y);
      for (const p of row) c.lineTo(p.x, p.y);
    }
    c.stroke();
  }
  function rungPath(c, color, width) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (let i = 0; i < C.rungs.length; i += 2) {
      const a = bent[C.rungs[i]],
        b = bent[C.rungs[i + 1]];
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
    }
    c.stroke();
  }
  function pointsOn(c, color, size) {
    c.fillStyle = color;
    for (const p of bent) {
      c.beginPath();
      c.arc(p.x, p.y, size, 0, 7);
      c.fill();
    }
  }

  const PALE = '#c3bdd0',
    ROWS1 = 480,
    RUNGS1 = 620;
  const BEND = [
    ['Rows', 230],
    ['Rungs', 600],
    ['Walkers', 800],
    ['Finished', 1000],
  ];
  $('bstages').innerHTML = BEND.map(([n, v]) => `<button data-v="${v}">${n}</button>`).join('');
  function bend() {
    const t = +$('bend').value,
      c = fit($('curve'), S, S);
    const stage = t < ROWS1 ? 0 : t < RUNGS1 ? 1 : t < 1000 ? 2 : 3;
    $('bstages')
      .querySelectorAll('button')
      .forEach((b, i) => b.setAttribute('aria-pressed', i === stage));
    if (stage === 0) {
      const n = Math.max(1, Math.round((bentRows.length * t) / ROWS1));
      rowPath(c, bentRows.slice(0, n), '#77708a', 2.6);
      rowPath(c, bentRows.slice(Math.max(0, n - 3), n), RED, 6);
      $('bsay').textContent =
        `Most rows start one spacing to the side of an earlier one and follow the flow both ways. ${n} of ${bentRows.length} rows are down.`;
    } else if (stage === 1) {
      rungPath(c, BLUE, 1.4);
      rowPath(c, bentRows, '#77708a', 2.2);
      $('bsay').textContent =
        'Rows are cut into points, and rungs join them sideways. This is a square grid, bent to fit the forms.';
    } else {
      const want = Math.round((bent.length * (t - RUNGS1)) / (1000 - RUNGS1));
      if (stage === 2) rowPath(c, bentRows, PALE, 1);
      let left = want,
        n = 0;
      for (const l of bentLines) {
        if (stage === 2 && left <= 0) break;
        strokes(c, [stage === 3 || left >= l.nodes.length ? l : partOf(l, left)]);
        left -= l.nodes.length;
        n++;
      }
      $('bsay').textContent =
        stage === 3
          ? 'The finished curved version, with line weight set by the light as before.'
          : `The same walkers run on the bent grid. ${n} of ${bentLines.length} lines are started.`;
    }
  }
  let brun = 0;
  function stopBend() {
    cancelAnimationFrame(brun);
    brun = 0;
    $('bplay').textContent = 'Play from the start';
  }
  $('bplay').onclick = () => {
    if (brun) return stopBend();
    $('bplay').textContent = 'Pause';
    const t0 = performance.now();
    const go = (now) => {
      const t = Math.max(0, now - t0) / 12;
      $('bend').value = Math.min(1000, t);
      bend();
      if (t < 1000) brun = requestAnimationFrame(go);
      else stopBend();
    };
    brun = requestAnimationFrame(go);
  };
  $('bend').oninput = () => {
    stopBend();
    bend();
  };
  $('bstages').onclick = (e) => {
    if (e.target.dataset.v) {
      stopBend();
      $('bend').value = e.target.dataset.v;
      bend();
    }
  };

  const BENT = 14;
  const near = [410, 500, 130, 92];
  function bends() {
    const [a, b, d] = $('bends').querySelectorAll('canvas');
    let c = closeUp(a, ...near, 0.3);
    rowPath(c, bentRows, INK, 2);
    c = closeUp(b, ...near, 0.3);
    rungPath(c, BLUE, 1.2);
    rowPath(c, bentRows, INK, 1.2);
    pointsOn(c, INK, 2);
    c = closeUp(d, ...near, 0);
    strokes(
      c,
      bentLines.filter((l, i) => i !== BENT).map((l) => ({ ...l, color: PALE })),
      4,
    );
    strokes(c, [{ ...bentLines[BENT], color: '#d2515e' }], 4.8);
  }

  // ---- One line: the tree and the loop around it ----
  const bx = shorts(ONE.x),
    by = shorts(ONE.y),
    bid = bytes(ONE.id),
    ends = shorts(ONE.tree),
    loopLight = bytes(ONE.light);
  const links = Array.from(ONE.joined, (j, i) => ({
    a: ends[2 * i],
    b: ends[2 * i + 1],
    joined: j === '1',
  }));
  const byWalker = links.filter((l) => !l.joined),
    byJoin = links.filter((l) => l.joined);
  const inOrder = [...byWalker, ...byJoin];
  const CORNER = [
    [-5, -5],
    [5, -5],
    [5, 5],
    [-5, 5],
  ];
  const corner = (i) => ({ x: bx[i >> 2] + CORNER[i & 3][0], y: by[i >> 2] + CORNER[i & 3][1] });

  /** The sketch's splice: every block is its own loop until a link opens two facing sides. */
  function splice(count) {
    const next = Uint32Array.from({ length: bx.length * 4 }, (_, i) => (i & ~3) | ((i + 1) & 3));
    for (const { a, b } of inOrder.slice(0, count)) {
      const dx = bx[b] - bx[a],
        dy = by[b] - by[a];
      const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0,
        facing = (side + 2) % 4;
      next[a * 4 + side] = b * 4 + ((facing + 1) % 4);
      next[b * 4 + facing] = a * 4 + ((side + 1) % 4);
    }
    return next;
  }
  const loop = [];
  {
    const next = splice(inOrder.length),
      first = links[0].a * 4;
    let i = first;
    do {
      loop.push({ ...corner(i), light: loopLight[loop.length] / 255 });
      i = next[i];
    } while (i !== first);
    loop.push(loop[0]);
  }
  function linkPath(c, list, color, width) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const { a, b } of list) {
      c.moveTo(bx[a], by[a]);
      c.lineTo(bx[b], by[b]);
    }
    c.stroke();
  }
  function loopsAt(c, count, width) {
    const next = splice(count),
      seen = new Uint8Array(next.length);
    let loops = 0;
    c.lineWidth = width;
    const paths = INKS.map(() => new Path2D());
    for (let i = 0; i < next.length; i++) {
      if (seen[i]) continue;
      const path = paths[((i >> 2) * 7) % 4];
      const p = corner(i);
      path.moveTo(p.x, p.y);
      let k = i;
      do {
        seen[k] = 1;
        k = next[k];
        const e = corner(k);
        path.lineTo(e.x, e.y);
      } while (k !== i);
      path.closePath();
      loops++;
    }
    paths.forEach((p, i) => {
      c.strokeStyle = loops === 1 ? ONE_INK : INKS[i];
      c.stroke(p);
    });
    return loops;
  }
  const straight = (i) =>
    i > 0 &&
    i < loop.length - 1 &&
    (loop[i - 1].x === loop[i + 1].x || loop[i - 1].y === loop[i + 1].y);
  const traced = document.createElement('canvas');
  let tracedTo = 0;
  /** Lay the loop on a layer up to point n, so each frame draws only what is new. */
  function traceTo(n, px) {
    if (traced.width !== px || tracedTo > n) {
      layer(traced, px);
      tracedTo = 0;
    }
    let stop = n;
    while (stop > tracedTo && stop < loop.length - 1 && !straight(stop)) stop--;
    if (stop > tracedTo) {
      drawSoft(traced.getContext('2d'), loop.slice(tracedTo, stop + 1));
      tracedTo = stop;
    }
  }
  /** drawLine with this version's softer gamma of 1. */
  function drawSoft(c, list) {
    const g = config.gamma;
    config.gamma = 1;
    drawLine(c, { nodes: list, color: ONE_INK });
    config.gamma = g;
  }

  const dense = new Image();
  const OW = 200,
    OJ = 330,
    OS = 600;
  const ONES = [
    ['Walk', 130],
    ['Join', 330],
    ['Merge', 480],
    ['Trace', 800],
    ['Finished', 1000],
  ];
  $('ostages').innerHTML = ONES.map(([n, v]) => `<button data-v="${v}">${n}</button>`).join('');
  function one() {
    const t = +$('one').value,
      c = fit($('loop'), S, S);
    const stage = t < OW ? 0 : t <= OJ ? 1 : t < OS ? 2 : t < 1000 ? 3 : 4;
    $('ostages')
      .querySelectorAll('button')
      .forEach((b, i) => b.setAttribute('aria-pressed', i === stage));
    let say;
    if (stage < 2) {
      linkPath(
        c,
        byWalker.slice(0, Math.round(byWalker.length * Math.min(1, t / (OW - 1)))),
        '#77708a',
        5,
      );
      if (stage)
        linkPath(c, byJoin.slice(0, Math.round((byJoin.length * (t - OW)) / (OJ - OW))), RED, 8);
      say = stage
        ? `Then ${byJoin.length} links join the paths into one tree, on the same object first.`
        : 'Walkers follow the flow as before, on a coarser grid.';
    } else if (stage === 2) {
      const n = loopsAt(
        c,
        Math.round(inOrder.length * clamp((t - OJ - 10) / (OS - OJ - 25), 0, 1)),
        3.4,
      );
      say =
        n > 1
          ? `Every square starts as its own little loop. Each tree link splices two loops into one. ${n.toLocaleString('en-US')} loops left.`
          : 'One loop is left. That is the line.';
    } else if (stage === 3) {
      const n = Math.max(2, Math.round(((loop.length - 1) * (t - OS)) / (995 - OS)));
      const end = Math.min(n, loop.length - 1);
      linkPath(c, inOrder, '#d9d4e2', 1.5);
      traceTo(end, $('loop').width);
      c.drawImage(traced, 0, 0, S, S);
      if (end > tracedTo) drawSoft(c, loop.slice(tracedTo, end + 1));
      c.fillStyle = RED;
      c.beginPath();
      c.arc(loop[end].x, loop[end].y, 9, 0, 7);
      c.fill();
      say = `One unbroken line, getting thicker in the shade. ${end.toLocaleString('en-US')} of ${(loop.length - 1).toLocaleString('en-US')} points.`;
    } else {
      if (dense.complete) c.drawImage(dense, 0, 0, S, S);
      say =
        'The denser render uses a grid less than half the spacing: one closed line through 42,828 points.';
    }
    $('osay').textContent = say;
  }
  let orun = 0;
  function stopOne() {
    cancelAnimationFrame(orun);
    orun = 0;
    $('oplay').textContent = 'Play from the start';
  }
  $('oplay').onclick = () => {
    if (orun) return stopOne();
    $('oplay').textContent = 'Pause';
    const t0 = performance.now();
    const go = (now) => {
      const t = Math.max(0, now - t0) / 18;
      $('one').value = Math.min(1000, t);
      one();
      if (t < 1000) orun = requestAnimationFrame(go);
      else stopOne();
    };
    orun = requestAnimationFrame(go);
  };
  $('one').oninput = () => {
    stopOne();
    one();
  };
  $('ostages').onclick = (e) => {
    if (e.target.dataset.v) {
      stopOne();
      $('one').value = e.target.dataset.v;
      one();
    }
  };

  function ones() {
    const box = [400, 480, 180, 128];
    const [a, b, d] = $('ones').querySelectorAll('canvas');
    const squares = (c) => {
      c.strokeStyle = PALE;
      c.lineWidth = 0.8;
      for (let i = 0; i < bx.length; i++)
        if (inside({ x: bx[i], y: by[i] }, ...box)) c.strokeRect(bx[i] - 10, by[i] - 10, 20, 20);
    };
    const walked = (c) => {
      linkPath(c, byWalker, '#77708a', 4);
      c.fillStyle = '#77708a';
      for (let i = 0; i < bx.length; i++) {
        c.beginPath();
        c.arc(bx[i], by[i], 2.6, 0, 7);
        c.fill();
      }
    };
    let c = closeUp(a, ...box, 0);
    squares(c);
    walked(c);
    c = closeUp(b, ...box, 0);
    squares(c);
    linkPath(c, byJoin, RED, 5);
    walked(c);
    c = closeUp(d, ...box, 0);
    linkPath(c, inOrder, '#d9d4e2', 4);
    weightOverride = 3;
    drawLine(c, { nodes: loop, color: ONE_INK });
    weightOverride = 0;
  }

  // ---- The whole sketch, live ----
  const START = { ...config, hatchDir: { ...config.hatchDir } };
  const KNOBS = [
    ['lightAngle', 'Light around', -3.14, 3.14, 0.02],
    ['lightHeight', 'Light height', 0.1, 3, 0.02],
    ['tilt', 'Hatch axis tilt', -1, 1, 0.02],
    ['pitch', 'Grid spacing', 8, 30, 0.5],
    ['seed', 'Seed', 1, 60, 1],
  ];
  const get = (k) => (k === 'tilt' ? config.hatchDir.x : config[k]);
  $('knobs').innerHTML = KNOBS.map(
    ([k, n, a, b, s]) =>
      `<label for="k-${k}">${n}<output id="o-${k}"></output></label><input type="range" id="k-${k}" min="${a}" max="${b}" step="${s}">`,
  ).join('');
  let gpu = null,
    queued = 0,
    liveLines = lines,
    livePitch = config.pitch;
  function showKnobs() {
    $('k-pitch').min = config.lattice === 'one line' ? 4.5 : 8;
    for (const [k] of KNOBS) {
      $('k-' + k).value = get(k);
      $('o-' + k).textContent = +get(k).toFixed(2);
    }
    document
      .querySelectorAll('#lattice button')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === config.lattice));
  }
  function paintLive() {
    strokes(fit($('live'), S, S), liveLines);
  }
  // Everything above reads the original settings, so put them back after each live run.
  const mine = { ...START, hatchDir: { ...START.hatchDir } };
  function withMine(fn) {
    Object.assign(config, mine, { hatchDir: mine.hatchDir });
    try {
      fn();
    } finally {
      Object.assign(config, START, { hatchDir: { ...START.hatchDir } });
    }
  }
  function redraw() {
    queued = 0;
    withMine(() => {
      showKnobs();
      try {
        gpu = gpu || createFieldRenderer(S, S);
        liveLines = buildLines(gpu.render()).lines;
        paintLive();
        $('livesay').textContent =
          `The whole sketch runs here: shader, grid and walkers. ${liveLines.length === 1 ? `One line through ${(liveLines[0].nodes.length - 1).toLocaleString('en-US')} points.` : `${liveLines.length} lines this time.`}`;
      } catch (e) {
        $('livesay').textContent =
          'These controls need WebGL 2, which this browser did not provide. The picture shows the original settings.';
      }
    });
  }
  const queue = () => {
    if (!queued) queued = requestAnimationFrame(redraw);
  };
  for (const [k] of KNOBS)
    $('k-' + k).oninput = (e) => {
      if (k === 'tilt') mine.hatchDir.x = +e.target.value;
      else mine[k] = +e.target.value;
      queue();
    };
  $('lattice').onclick = (e) => {
    const v = e.target.dataset.v;
    if (!v) return;
    // the sketch has its own spacing and gamma for one line
    if ((v === 'one line') !== (mine.lattice === 'one line'))
      Object.assign(
        mine,
        v === 'one line' ? { pitch: 4.5, gamma: 1 } : { pitch: START.pitch, gamma: START.gamma },
      );
    mine.lattice = v;
    queue();
  };
  $('reset').onclick = () => {
    Object.assign(mine, START, { hatchDir: { ...START.hatchDir } });
    queue();
  };

  // ---- Go ----
  let width = 0;
  function all() {
    hero();
    ticks(fit($('ticks'), S, S), 1, 3);
    probe();
    grid();
    drawStep($('walk'), crop, at);
    moves();
    weights();
    bend();
    bends();
    one();
    ones();
    withMine(paintLive);
  }
  showKnobs();
  setStep(log.findIndex((s) => s.kind === 'turn'));
  dense.onload = one;
  dense.src = 'one-line.png';
  shade.onload = all;
  shade.src = 'light.jpg';
  all();
  const watch = new ResizeObserver(() => {
    if (document.body.clientWidth !== width) {
      width = document.body.clientWidth;
      all();
    }
  });
  watch.observe(document.body);
}
