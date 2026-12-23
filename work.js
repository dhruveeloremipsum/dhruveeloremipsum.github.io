/* The work section: a tall stack of titles under water (see water.js).
   Scrolling shows every title sharp. Hovering one keeps it in focus, lets the
   rest sink out of focus, and floats that project's picture up beside the cursor.
   The real links sit on top, invisible, so clicks and keyboards just work. */
(() => {
  'use strict';

  /* ---------- Tuning ---------- */
  const LOOK = {
    refraction: 0.8,     // how far ripples bend titles and pictures
    pictureWidth: 0.34,  // share of the screen width
    pictureMax: 500,     // px
    hoverDrop: 0.45,     // splash when a new title comes into focus
    pointerPush: 0.24    // gentler than the moon, so titles stay readable
  };

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const touch = matchMedia('(hover: none)');
  const root = document.documentElement;
  const section = document.getElementById('work');
  const stage = document.getElementById('work-stage');
  const tag = document.getElementById('work-tag');
  const links = [...document.querySelectorAll('#work-list a')];
  const titles = links.map((a) => a.querySelector('.work-title').textContent.trim().toUpperCase());
  const notes = links.map((a) => a.querySelector('.work-note').textContent.trim());
  const COUNT = links.length;

  const plain = () => root.classList.remove('work-live');
  document.fonts.load('700 100px "DM Sans"', titles.join('')).catch(() => {}).then(start).catch((err) => {
    console.warn('Showing the plain work list:', err.message);
    plain();
  });

  /* Titles are painted once, with two softened copies, so focus costs one lookup.
     red = sharp, green = soft, blue = very soft */
  const SOFTEN = `#version 300 es
  precision highp float; precision highp sampler2DArray;
  in vec2 uv; out vec4 o;
  uniform sampler2DArray src; uniform float layer, em; uniform vec2 size;
  float soft(float sigma){
    float lod = max(0., log2(sigma * .6)), sum = 0., all = 0.;
    for (int y = -5; y <= 5; y++) for (int x = -5; x <= 5; x++) {
      vec2 d = vec2(x, y) * .55;
      float w = exp(-.5 * dot(d, d));
      sum += w * textureLod(src, vec3(uv + d * sigma / size, layer), lod).r; all += w;
    }
    return sum / all;
  }
  void main(){ o = vec4(textureLod(src, vec3(uv, layer), 0.).r, soft(em * .028), soft(em * .085), 1.); }`;

  const VIEW = `#version 300 es
  precision highp float; precision highp sampler2DArray;
  in vec2 uv; out vec4 o;
  uniform sampler2D water, before, after; uniform sampler2DArray words;
  uniform vec2 cell, res, size, layer, beforeHalf, afterHalf, place, origin;
  uniform float top, row, bend, hush, reveal, show, time, sway;
  uniform float focus[${COUNT}];

  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x+q.y)*q.z); }
  float H(vec2 d){ return texture(water, uv + d*cell).x; }

  vec4 picture(sampler2D t, vec2 p, vec2 halfSize){
    vec2 q = p - place, e = halfSize - abs(q);
    float a = smoothstep(-.6, .6, min(e.x, e.y));
    return vec4(textureLod(t, clamp(q / halfSize * .5 + .5, 0., 1.), 0.).rgb, a);
  }

  void main(){
    vec2 px = vec2(uv.x, 1. - uv.y) * size, mid = size * .5;               // css pixels, y down
    float r = H(vec2(1,0)), l = H(vec2(-1,0)), t = H(vec2(0,1)), b = H(vec2(0,-1));
    vec2 g = vec2(r - l, t - b) * .5;
    float curve = r + l + t + b - 4.*H(vec2(0));
    vec2 off = g * bend;
    off /= 1. + length(off) * 7.;
    vec2 p = px + vec2(off.x, -off.y) * size.y;
    vec2 flat_p = p;

    // Towards the top and bottom the surface curves away, stretching and swaying the titles
    float ny = (px.y - mid.y) / mid.y;
    float e = smoothstep(.38, 1., abs(ny)); e *= e;
    p.x = mid.x + (p.x - mid.x) * (1. - .20 * e);
    p.y -= ny * e * row * .30;
    p += e * row * vec2(.16 * sin(p.y * 6.5 / row * .5 + time * .8), .17 * sin(p.x * 1.15 / row + time * .65) + .08 * sin(p.x * 2.6 / row - time * .9));

    vec3 night = vec3(.0863, .1373, .2471);
    float pool = exp(-dot((px - mid) / size, (px - mid) / size) * 7.) * (1. - ny*ny);
    vec3 c = night + vec3(.035, .06, .12) * pool;

    float under = 0., over = 0., shade = 0.;
    float at = floor((p.y - top) / row);
    for (int j = -1; j <= 1; j++) {
      int i = int(at) + j;
      if (i < 0 || i >= ${COUNT}) continue;
      vec2 q = vec2((p.x - mid.x) / layer.x, (p.y - top - (float(i) + .5) * row) / layer.y) + .5;
      if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) continue;
      vec3 s = textureLod(words, vec3(q, float(i)), 0.).rgb;
      float f = focus[i];
      float blur = max(hush * (1. - f), e * .75);
      float ink = blur < .5 ? mix(s.r, s.g, blur * 2.) : mix(s.g, s.b, blur * 2. - 1.);
      ink *= mix(1., .40, hush * (1. - f)) * (1. - .55 * e);
      under = max(under, ink * (1. - f));
      over = max(over, ink * f);
      shade = max(shade, s.b * f);
    }
    vec3 moonlight = vec3(.953, .965, .988);
    c = mix(c, mix(vec3(.62, .72, .92), moonlight, 1. - hush * .7), under);

    // The new picture spreads out from the cursor like a ring on water
    if (show > .002) {
      vec2 from = px - origin;
      float d = length(from) / size.y;
      float wob = .012 * sin(atan(from.y, from.x) * 7. + time * 3.) + .010 * sin(atan(from.y, from.x) * 11. - time * 2.);
      float front = reveal * 1.5 - .02;
      float in_ = 1. - smoothstep(front - .10, front, d + wob);
      float ring = exp(-pow((d + wob - front + .05) / .055, 2.)) * (1. - reveal);
      vec2 ip = flat_p - normalize(from + .001) * ring * size.y * .05;
      vec4 A = picture(before, ip, beforeHalf), B = picture(after, ip, afterHalf);
      float a = mix(A.a, B.a, in_);
      vec3 pic = mix(A.rgb * A.a, B.rgb * B.a, in_) / max(a, .001);
      pic += vec3(.8, .89, 1.) * ring * .30;
      a *= show;
      c = mix(c, pic * (1. - .55 * shade), a);
    }
    c = mix(c, moonlight, over);

    vec3 n = normalize(vec3(-g * 7., 1.));
    float glint = pow(max(dot(n, normalize(vec3(-.42,.62,.66))), 0.), 26.);
    c += vec3(.80,.89,1.) * glint * .34;
    c *= 1. + clamp(-curve * 2.4, -.20, .28);
    c += (hash(gl_FragCoord.xy) - .5) * .018;
    o = vec4(c, 1.);
  }`;

  function start() {
    root.classList.add('work-live');

    let width = 0, height = 0, row = 60, first = 0, painted = '';
    let words = null, layer = [1, 1];
    const focus = new Float32Array(COUNT);
    const pictures = links.map(() => null);
    const blank = { half: [1, 1] };
    let active = -1, shown = blank, previous = blank, wanted = -1;
    let hush = 0, reveal = 1, show = 0, scrolledAt = -10, lastScroll = scrollY;
    let mouse = null, keyboard = -1;
    const place = [0, 0], origin = [0, 0];

    const water = createWater({
      canvas: document.getElementById('work-canvas'),
      stage, area: section, fragment: VIEW, water: { pointerPush: LOOK.pointerPush, tapPush: 1 }, lost: plain, layout, tick, uniforms
    });
    const { gl } = water;
    const soften = water.program(SOFTEN);

    const empty = (kind) => {
      const t = gl.createTexture();
      gl.bindTexture(kind, t);
      gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return t;
    };
    blank.tex = empty(gl.TEXTURE_2D);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    /* ---------- Titles ---------- */
    function paintTitles() {
      const type = getComputedStyle(links[0].querySelector('.work-title'));
      const em = parseFloat(type.fontSize);
      const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const setFont = (px) => {
        pen.font = `700 ${px}px ${type.fontFamily}`;
        if ('letterSpacing' in pen) pen.letterSpacing = `${-0.03 * px}px`;
        pen.textAlign = 'center';
        pen.textBaseline = 'alphabetic';
      };
      setFont(em);
      const widest = Math.max(...titles.map((t) => pen.measureText(t).width));
      const cap = pen.measureText('H').actualBoundingBoxAscent / em;
      layer = [widest + em, em * 1.6];

      const scale = Math.min(Math.min(devicePixelRatio || 1, 2), Math.min(2560, gl.getParameter(gl.MAX_TEXTURE_SIZE)) / layer[0]);
      const w = Math.ceil(layer[0] * scale), h = Math.ceil(layer[1] * scale);
      const levels = 1 + Math.floor(Math.log2(Math.max(w, h)));
      const src = empty(gl.TEXTURE_2D_ARRAY);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.R8, w, h, COUNT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      pen.canvas.width = w;
      pen.canvas.height = h;
      setFont(em * scale);
      titles.forEach((t, i) => {
        pen.fillStyle = '#000';
        pen.fillRect(0, 0, w, h);
        pen.fillStyle = '#fff';
        pen.fillText(t, w / 2, h / 2 + cap * em * scale / 2);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, pen.canvas);
      });
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);

      if (words) gl.deleteTexture(words);
      words = empty(gl.TEXTURE_2D_ARRAY);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, COUNT);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, w, h);
      gl.useProgram(soften.p);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, src);
      gl.uniform1i(soften.u.src, 1);
      gl.uniform2f(soften.u.size, w, h);
      gl.uniform1f(soften.u.em, em * scale);
      for (let i = 0; i < COUNT; i++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, words, 0, i);
        gl.uniform1f(soften.u.layer, i);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(src);
    }

    function layout(box) {
      width = box.width;
      height = box.height;
      const a = links[0].getBoundingClientRect();
      row = a.height;
      first = a.top - section.getBoundingClientRect().top;
      const key = `${getComputedStyle(links[0].querySelector('.work-title')).fontSize}@${devicePixelRatio}`;
      if (key !== painted) { painted = key; paintTitles(); }
      pictures.forEach((p) => p && fit(p));
    }

    /* ---------- Pictures: fetched as the section comes near ---------- */
    function fit(p) {
      const w = touch.matches ? Math.min(width * 0.74, 380) : Math.min(width * LOOK.pictureWidth, LOOK.pictureMax);
      const h = Math.min(w / p.ratio, height * 0.46);
      p.half = [h * p.ratio / 2, h / 2];
    }
    async function loadPictures() {
      for (let i = 0; i < COUNT; i++) {
        const image = new Image();
        image.src = links[i].dataset.image;
        try { await image.decode(); } catch { continue; }
        const p = { tex: empty(gl.TEXTURE_2D), ratio: image.naturalWidth / image.naturalHeight };
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
        fit(p);
        pictures[i] = p;
      }
    }
    const near = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { near.disconnect(); loadPictures(); }
    }, { rootMargin: '100% 0px' });
    near.observe(section);

    /* ---------- What is in focus ---------- */
    addEventListener('pointermove', (e) => {
      mouse = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null;
      keyboard = -1;
    }, { passive: true });
    root.addEventListener('pointerleave', () => { mouse = null; });
    links.forEach((a, i) => {
      a.addEventListener('focus', () => { if (a.matches(':focus-visible')) keyboard = i; });
      a.addEventListener('blur', () => { if (keyboard === i) keyboard = -1; });
    });

    const listTop = () => section.getBoundingClientRect().top + first - stage.getBoundingClientRect().top;
    const rowAt = (y) => {
      const i = Math.floor((y - listTop()) / row);
      return i >= 0 && i < COUNT ? i : -1;
    };

    let snap = true;
    function tick(now, delta) {
      const box = stage.getBoundingClientRect();
      if (Math.abs(scrollY - lastScroll) > 1.5) scrolledAt = now;
      lastScroll = scrollY;
      const focusLine = height * 0.34;

      let point = null, next = -1;
      if (keyboard >= 0) {
        next = keyboard;
        point = [width * 0.5, listTop() + (keyboard + 0.5) * row];
      } else if (mouse && !touch.matches && mouse[1] >= box.top && mouse[1] <= box.bottom) {
        point = [mouse[0] - box.left, mouse[1] - box.top];
        if (now - scrolledAt > 0.13) next = rowAt(point[1]);
      } else if (touch.matches) {
        next = rowAt(focusLine);
        point = [width / 2, focusLine];
      }

      if (next !== active) {
        active = next;
        if (active >= 0) {
          tag.textContent = notes[active];
          if (!reducedMotion.matches) {
            const x = point[0] / width, y = 1 - point[1] / height, small = touch.matches ? 0.5 : 1;
            water.push(x, y, x, y, LOOK.hoverDrop * small, 0.045 * small);
          }
        }
      }
      // Swap the picture once it has arrived
      if (active >= 0 && wanted !== active && pictures[active]) {
        wanted = active;
        const hidden = show < 0.05;
        previous = hidden ? blank : shown;
        shown = pictures[active];
        reveal = 0;
        origin[0] = point[0];
        origin[1] = point[1];
        if (hidden) snap = true;
      }

      const ease = (speed) => (reducedMotion.matches ? 1 : 1 - Math.exp(-delta * speed));
      for (let i = 0; i < COUNT; i++) focus[i] += ((i === active ? 1 : 0) - focus[i]) * ease(11);
      hush += ((active >= 0 ? 1 : 0) - hush) * ease(active >= 0 ? 8 : 6);
      show += ((active >= 0 && wanted === active ? 1 : 0) - show) * ease(active >= 0 ? 14 : 7);
      if (active < 0 && show < 0.01) wanted = -1;
      reveal = reducedMotion.matches ? 1 : Math.min(1, reveal + delta / 0.95);

      if (point && active >= 0) {
        const [hw, hh] = shown.half, edge = 16;
        let x, y;
        if (touch.matches) {
          x = width / 2;
          y = focusLine + row * 0.9 + hh + 34;
        } else {
          x = Math.max(hw + edge, Math.min(width - hw - edge, point[0] + hw * 0.55 + 60));
          const rowMid = listTop() + (active + 0.5) * row;
          y = rowMid + row * 0.42 + hh;
          if (y + hh > height - edge) y = rowMid - row * 0.42 - hh;
          y = Math.max(hh + edge, Math.min(height - hh - edge, y));
        }
        const k = snap ? 1 : ease(9);
        snap = false;
        place[0] += (x - place[0]) * k;
        place[1] += (y - place[1]) * k;

        const tw = tag.offsetWidth, th = tag.offsetHeight;
        const tx = touch.matches ? place[0] - hw : Math.min(point[0] + 16, width - tw - 8);
        const ty = touch.matches ? place[1] - hh - th - 6 : Math.max(8, listTop() + active * row - th + 6);
        tag.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
      }
      tag.classList.toggle('is-on', active >= 0 && (!touch.matches || wanted === active));
    }

    function uniforms(gl, u, now) {
      const bind = (unit, kind, tex, where) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(kind, tex);
        gl.uniform1i(where, unit);
      };
      bind(1, gl.TEXTURE_2D_ARRAY, words, u.words);
      bind(2, gl.TEXTURE_2D, previous.tex, u.before);
      bind(3, gl.TEXTURE_2D, shown.tex, u.after);
      gl.uniform2f(u.size, width, height);
      gl.uniform2f(u.layer, ...layer);
      gl.uniform2f(u.beforeHalf, ...previous.half);
      gl.uniform2f(u.afterHalf, ...shown.half);
      gl.uniform2f(u.place, ...place);
      gl.uniform2f(u.origin, ...origin);
      gl.uniform1f(u.top, listTop());
      gl.uniform1f(u.row, row);
      gl.uniform1f(u.bend, LOOK.refraction);
      gl.uniform1f(u.hush, hush);
      gl.uniform1f(u.reveal, 1 - Math.pow(1 - reveal, 2.2));
      gl.uniform1f(u.show, show);
      gl.uniform1f(u.time, reducedMotion.matches ? 0 : now % 1000);
      gl.uniform1fv(u['focus[0]'], focus);
    }

    water.start();
  }
})();
