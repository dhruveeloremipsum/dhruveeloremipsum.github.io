/* The contact section: water you can write on (see water.js).
   Moving the cursor leaves a faint thread of light. Pressing and dragging writes.
   Ink holds its shape for a moment, then drifts off with the water. */
(() => {
  'use strict';

  /* ---------- Tuning ---------- */
  const PEN = {
    holds: 5.5,         // seconds writing stays readable before it melts
    width: 0.0046,      // written line, as a share of the section height
    threadWidth: 0.0024,
    threadLight: 0.30,  // brightness of the trail when not pressing
    helloEvery: 16      // seconds of quiet before the water writes hello again
  };

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;
  const section = document.getElementById('contact');
  const pool = document.getElementById('contact-pool');
  const links = [...section.querySelectorAll('a')];
  const BATCH = 24;

  // r = light, g = freshness (1 when written, 0 when it lets go)
  const INK = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D prev, water; uniform vec2 cell; uniform float aspect, delta, time, holds;
  uniform vec4 line[${BATCH}]; uniform vec2 pen[${BATCH}]; uniform int count;
  float H(vec2 d){ return texture(water, uv + d*cell).x; }
  void main(){
    float fresh = textureLod(prev, uv, 0.).g, loose = 1. - smoothstep(0., .45, fresh);
    vec2 g = vec2(H(vec2(1,0)) - H(vec2(-1,0)), H(vec2(0,1)) - H(vec2(0,-1)));
    vec2 p = uv * vec2(aspect, 1.);
    vec2 swirl = vec2(sin(p.y*9. + time*.5) + .6*sin(p.y*21. - time*.7 + p.x*5.), cos(p.x*8. - time*.4) + .6*cos(p.x*19. + time*.6 + p.y*6.));
    vec2 go = (swirl * .011 + vec2(0., .006)) * loose + g * .22 * loose;
    vec2 from = uv - go * delta / vec2(aspect, 1.);
    vec2 ink = textureLod(prev, from, 0.).rg;
    ink.r *= exp(-delta * mix(.05, 1.0, loose));
    ink.g = max(0., ink.g - delta / holds);
    for (int i = 0; i < count; i++) {
      vec2 a = line[i].xy * vec2(aspect, 1.), b = line[i].zw * vec2(aspect, 1.), ab = b - a;
      float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-9), 0., 1.);
      float d = distance(p, a + ab*t) / pen[i].x;
      float mark = pen[i].y * (1. - smoothstep(.55, 1.35, d));
      if (mark > .02) ink.g = max(ink.g, pen[i].y * smoothstep(.02, .2, mark));
      ink.r = max(ink.r, mark);
    }
    o = vec4(ink, 0., 1.);
  }`;

  const VIEW = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D water, ink; uniform vec2 cell, res, inkCell; uniform vec3 nib, moon; uniform float time;
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x+q.y)*q.z); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float H(vec2 d){ return texture(water, uv + d*cell).x; }
  float glow(vec2 at, float lod){
    vec2 s = inkCell * exp2(lod) * .5;
    return .25 * (textureLod(ink, at + s*vec2(1,.4), lod).r + textureLod(ink, at + s*vec2(-1,-.4), lod).r
                + textureLod(ink, at + s*vec2(-.4,1), lod).r + textureLod(ink, at + s*vec2(.4,-1), lod).r);
  }
  void main(){
    float aspect = res.x / res.y;
    float r = H(vec2(1,0)), l = H(vec2(-1,0)), t = H(vec2(0,1)), b = H(vec2(0,-1));
    vec2 g = vec2(r - l, t - b) * .5;
    float curve = r + l + t + b - 4.*H(vec2(0));
    vec2 off = g * .5; off /= 1. + length(off) * 7.;
    vec2 at = uv + off / vec2(aspect, 1.), p = at * vec2(aspect, 1.);

    vec3 night = vec3(.0863, .1373, .2471);
    vec2 q = (p - moon.xy) / moon.z;
    float edge = smoothstep(0., .22, uv.y) * smoothstep(1., .80, uv.y);
    vec3 c = night + vec3(.13, .20, .36) * exp(-dot(q, q) * .55) * edge;

    // The moon's reflection, broken into slivers by the swell
    float sway = .10 * sin(p.y * 26. + time * .9) + .06 * sin(p.y * 61. - time * 1.3);
    float body = exp(-pow((q.x + sway) / (.42 + .16 * abs(q.y)), 2.)) * exp(-q.y*q.y * .75);
    float slivers = smoothstep(.42, .80, noise(vec2(q.x * 1.6 + time * .05, p.y * 46. - time * .35)));
    c += vec3(.62, .74, .96) * body * (.05 + .25 * slivers) * edge;

    float core = textureLod(ink, at, 0.).r;
    float near = glow(at, 2.), mid = glow(at, 4.), far = glow(at, 5.5);
    c += vec3(1., .82, .46) * (near * .55 + mid * .75) + vec3(.50, .64, 1.) * far * .85;
    c = mix(c, vec3(1., .985, .93), clamp(core * 1.15, 0., 1.));

    float d = distance(uv * vec2(aspect, 1.), nib.xy * vec2(aspect, 1.));
    c += vec3(1., .88, .62) * nib.z * (exp(-d*d * 9000.) * .6 + exp(-d * 26.) * .20);

    vec3 n = normalize(vec3(-g * 7., 1.));
    float glint = pow(max(dot(n, normalize(vec3(-.42,.62,.66))), 0.), 26.);
    c += vec3(.80,.89,1.) * glint * .45;
    c *= 1. + clamp(-curve * 2.4, -.20, .28);
    c += (hash(gl_FragCoord.xy) - .5) * .018;
    o = vec4(c, 1.);
  }`;

  /* One continuous stroke that reads "hello". Baseline 0, x-height 1. */
  const HELLO = [
    [-.15,.1],[.3,.75],[.78,1.75],[.78,2.25],[.55,2.25],[.38,1.6],[.34,.8],[.3,0],[.4,.55],[.68,.98],[.95,.85],[.96,.35],[1.08,.02],[1.32,.12],
    [1.66,.48],[1.92,.82],[1.78,1.04],[1.54,.86],[1.48,.42],[1.68,.03],[2.02,.12],
    [2.38,.8],[2.72,1.75],[2.72,2.22],[2.5,2.22],[2.34,1.6],[2.3,.7],[2.4,.08],[2.68,.08],
    [3.02,.8],[3.36,1.75],[3.36,2.22],[3.14,2.22],[2.98,1.6],[2.94,.7],[3.04,.08],[3.3,.1],
    [3.56,.5],[3.86,.98],[3.66,.86],[3.54,.42],[3.74,.02],[4.08,.16],[4.2,.62],[3.98,.99],[3.92,.8],[4.2,.72],[4.72,.95]
  ];
  function smooth(points, per = 9) {
    const out = [], at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      for (let k = 0; k < per; k++) {
        const t = k / per, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t2 + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t3)));
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }

  document.fonts.ready.then(start).catch((err) => {
    console.warn('Showing the still contact section:', err.message);
    root.classList.remove('ink-live');
  });

  function start() {
    let ink = [], inkWidth = 0, moon = [0.8, 0.6, 0.3];
    const INK_HEIGHT = 640;
    const marks = [];           // [x0, y0, x1, y1, width, light], waiting to be drawn
    const scripts = [];         // strokes the water draws by itself
    let entered = 0, lastHello = -99, touched = -99, nibOn = 0, over = false, writing = false;
    const nib = [0.5, 0.6];

    const water = createWater({
      canvas: document.getElementById('contact-canvas'),
      stage: section,
      fragment: VIEW,
      water: { pointerPush: 0.10, pointerSize: 0.022, tapPush: 0.45 },
      lost: () => root.classList.remove('ink-live'),
      layout, tick, uniforms
    });
    const { gl } = water;
    const inkPass = water.program(INK);

    function layout(box) {
      const s = pool.getBoundingClientRect();
      moon = [
        (s.left - box.left + s.width / 2) / box.height,
        1 - (s.top - box.top + s.height * 0.54) / box.height,
        Math.min(s.height * 0.42, s.width * 0.42) / box.height
      ];
      const w = Math.max(64, Math.min(1500, Math.round(INK_HEIGHT * box.width / box.height)));
      if (Math.abs(w - inkWidth) < 2) return;
      inkWidth = w;
      ink.forEach(water.drop);
      ink = [0, 1].map(() => {
        const t = water.target(w, INK_HEIGHT, gl.RGBA16F, gl.HALF_FLOAT, gl.LINEAR_MIPMAP_LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.generateMipmap(gl.TEXTURE_2D);
        return t;
      });
    }

    /* ---------- The visitor's pen ---------- */
    const locate = (e) => {
      const b = section.getBoundingClientRect();
      return [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height];
    };
    let last = null, girth = 1;
    const now = () => performance.now() / 1000;
    const mark = (a, b, width, light) => { if (marks.length < 600) marks.push([...a, ...b, width, light]); };

    section.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('a')) return;
      writing = true;
      last = locate(e);
      girth = 1;
      section.classList.add('is-writing');
      if (e.pointerType === 'mouse') { e.preventDefault(); mark(last, last, PEN.width, 1); }
      scripts.length = 0;
      touched = now();
    });
    // Stops a press-and-drag from selecting the text underneath
    section.addEventListener('mousedown', (e) => { if (!e.target.closest('a')) e.preventDefault(); });
    addEventListener('pointermove', (e) => {
      if (!last && !over) return;
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of events.length ? events : [e]) {
        const at = locate(ev);
        if (last) {
          const moved = Math.hypot((at[0] - last[0]) * water.aspect, at[1] - last[1]);
          if (moved < 0.0008) continue;
          girth += (Math.max(0.65, 1.25 - moved * 14) - girth) * 0.25;   // quick strokes run thinner
          if (writing) mark(last, at, PEN.width * girth, 1);
          else if (e.pointerType === 'mouse') mark(last, at, PEN.threadWidth, PEN.threadLight);
        }
        last = at;
      }
      if (last) { nib[0] = last[0]; nib[1] = last[1]; }
      if (writing) { touched = now(); section.classList.add('has-written'); }
    }, { passive: true });
    const lift = (e) => {
      writing = false;
      section.classList.remove('is-writing');
      if (!e || e.pointerType !== 'mouse') { last = null; over = false; }
    };
    addEventListener('pointerup', lift);
    addEventListener('pointercancel', lift);
    section.addEventListener('pointerenter', (e) => { over = true; last = locate(e); });
    section.addEventListener('pointerleave', () => { over = false; if (!writing) last = null; });

    /* ---------- Strokes the water draws by itself ---------- */
    function play(points, seconds, width, light = 1) {
      let length = 0;
      const path = points.map((p, i) => {
        if (i) length += Math.hypot((p[0] - points[i - 1][0]) * water.aspect, p[1] - points[i - 1][1]);
        return [p[0], p[1], length];
      });
      scripts.push({ path, length, seconds, width, light, done: 0, next: 1 });
    }
    function hello() {
      const span = 4.87, wide = Math.min(moon[2] * 2.1, water.aspect * 0.74), unit = wide / span;
      play(smooth(HELLO).map(([x, y]) => [
        (moon[0] + (x - 2.28) * unit) / water.aspect,
        moon[1] + (y - 1.1 + (x - 2.28) * 0.06) * unit
      ]), 2.9, PEN.width * 1.1);
    }
    function underline(a) {
      const b = section.getBoundingClientRect(), r = a.getBoundingClientRect();
      const y = 1 - (r.bottom - r.height * 0.14 - b.top) / b.height, x0 = (r.left - b.left) / b.width, x1 = (r.right - b.left) / b.width;
      play(smooth([[x0, y], [x0 + (x1 - x0) * 0.35, y + 0.003], [x0 + (x1 - x0) * 0.7, y - 0.003], [x1, y + 0.002]]), 0.5, PEN.width * 0.8, 0.9);
    }
    links.forEach((a) => {
      a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !writing) underline(a); });
      a.addEventListener('focus', () => { if (a.matches(':focus-visible')) underline(a); });
    });

    function tick(time, delta) {
      const box = section.getBoundingClientRect();
      const arrived = box.top < innerHeight * 0.35;
      entered = arrived ? entered || time : 0;
      const quiet = Math.min(time - touched, time - lastHello);
      if (!reducedMotion.matches && entered && !scripts.length && !writing && time - entered > 0.5 && quiet > PEN.helloEvery) {
        lastHello = time;
        hello();
      }
      for (const s of scripts) {
        s.done = Math.min(s.length, s.done + s.length * delta / (reducedMotion.matches ? 0.001 : s.seconds));
        while (s.next < s.path.length && s.path[s.next][2] <= s.done) {
          const a = s.path[s.next - 1], b = s.path[s.next++];
          mark(a.slice(0, 2), b.slice(0, 2), s.width, s.light);
          if (s.next % 5 === 0 && !reducedMotion.matches) water.push(b[0], b[1], b[0], b[1], 0.05, 0.02);
        }
      }
      for (let i = scripts.length; i--;) if (scripts[i].next >= scripts[i].path.length) scripts.splice(i, 1);
      nibOn += ((over || writing ? 1 : 0) - nibOn) * Math.min(1, delta * 8);

      let first = true;
      while (first || marks.length) {
        const batch = marks.splice(0, BATCH);
        gl.useProgram(inkPass.p);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, water.surface.tex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, ink[0].tex);
        gl.uniform1i(inkPass.u.water, 0);
        gl.uniform1i(inkPass.u.prev, 1);
        gl.uniform2f(inkPass.u.cell, 1 / water.surface.w, 1 / water.surface.h);
        gl.uniform1f(inkPass.u.aspect, water.aspect);
        gl.uniform1f(inkPass.u.delta, first ? delta : 0);
        gl.uniform1f(inkPass.u.time, time % 1000);
        gl.uniform1f(inkPass.u.holds, PEN.holds);
        gl.uniform1i(inkPass.u.count, batch.length);
        if (batch.length) {
          gl.uniform4fv(inkPass.u['line[0]'], batch.flatMap((m) => m.slice(0, 4)));
          gl.uniform2fv(inkPass.u['pen[0]'], batch.flatMap((m) => m.slice(4)));
        }
        water.draw(ink[1].fb, ink[1].w, ink[1].h);
        ink.reverse();
        first = false;
      }
      gl.bindTexture(gl.TEXTURE_2D, ink[0].tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }

    function uniforms(gl, u, time) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, ink[0].tex);
      gl.uniform1i(u.ink, 1);
      gl.uniform2f(u.inkCell, 1 / ink[0].w, 1 / ink[0].h);
      gl.uniform3f(u.nib, nib[0], nib[1], nibOn);
      gl.uniform3f(u.moon, ...moon);
      gl.uniform1f(u.time, reducedMotion.matches ? 0 : time % 1000);
    }

    root.classList.add('ink-live');
    water.start();
  }
})();
