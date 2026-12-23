/* The shared water engine behind the moon and the work section.
   A wave equation runs on a small grid; whatever the page draws is refracted through it.

   createWater({ canvas, stage, area, fragment, water, layout, uniforms, tick, lost })
     stage     element the canvas covers          area   element that listens for taps
     fragment  shader for the picture; it always gets `water`, `cell` and `res`
     layout    (box) after a resize               tick   (now, delta) before each frame
     uniforms  (gl, u, now) just before drawing   lost   if the graphics context goes away */
(() => {
  'use strict';

  const DEFAULTS = {
    grid: 256,          // simulation cells down the height of the stage
    stepsPerSecond: 120,
    pointerPush: 0.42,  // ripple strength when the cursor moves
    pointerSize: 0.028, // ripple width, as a share of the stage height
    tapPush: 1.5
  };

  window.createWater = ({ canvas, stage, area = stage, fragment, water = {}, layout, uniforms, tick, lost }) => {
    const WATER = { ...DEFAULTS, ...water };
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('Float render targets are not available');
    }

    const VERT = `#version 300 es
    out vec2 uv;
    void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

    // x = height, y = velocity
    const SIM = `#version 300 es
    precision highp float;
    in vec2 uv; out vec4 o;
    uniform sampler2D prev; uniform vec2 cell; uniform float aspect;
    uniform vec4 stroke; uniform float push, size;
    float h(vec2 d){ return texture(prev, uv + d*cell).x; }
    void main(){
      vec2 s = texture(prev, uv).xy;
      float around = (h(vec2(1,0)) + h(vec2(-1,0)) + h(vec2(0,1)) + h(vec2(0,-1))) * .2
                   + (h(vec2(1,1)) + h(vec2(-1,1)) + h(vec2(1,-1)) + h(vec2(-1,-1))) * .05;
      s.y += (around - s.x) * .62;
      vec2 edge = min(uv, 1. - uv) * vec2(aspect, 1.);
      float calm = smoothstep(0., .07, min(edge.x, edge.y));   // soak up waves at the edges
      s.y *= mix(.93, .9965, calm);
      s.x = (s.x + s.y) * .9992;
      if (push != 0.) {
        vec2 q = vec2(aspect,1.), a = stroke.xy*q, b = stroke.zw*q, p = uv*q, ab = b - a;
        float t = clamp(dot(p-a,ab) / max(dot(ab,ab), 1e-8), 0., 1.);
        float d = distance(p, a + ab*t) / size;
        s.x -= push * exp(-d*d);
      }
      o = vec4(clamp(s, -4., 4.), 0., 1.);
    }`;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader failed');
      return s;
    };
    const program = (frag) => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link failed');
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(p, i);
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    const target = (w, h, internal, type, min) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('render target failed');
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { tex, fb, w, h };
    };
    const drop = (t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); };
    const draw = (to, w, h) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to);
      gl.viewport(0, 0, w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    gl.bindVertexArray(gl.createVertexArray());
    const sim = program(SIM), view = program(fragment);
    let quality = 1, grids = [], simKey = '', aspect = 1, awake = false;

    function resize() {
      const box = stage.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const dpr = Math.min(devicePixelRatio || 1, 2) * quality;
      canvas.width = Math.max(1, Math.round(box.width * dpr));
      canvas.height = Math.max(1, Math.round(box.height * dpr));
      aspect = box.width / box.height;
      const w = Math.max(64, Math.min(900, Math.round(WATER.grid * aspect)));
      if (simKey !== `${w}`) {
        simKey = `${w}`;
        grids.forEach(drop);
        grids = [0, 1].map(() => target(w, WATER.grid, gl.RGBA16F, gl.HALF_FLOAT, gl.LINEAR));
      }
      if (layout) layout(box);
    }

    /* Each entry is one push on the water: [x0, y0, x1, y1, strength, size], from the bottom left, 0 to 1 */
    const pushes = [];
    const push = (...p) => { if (awake && pushes.length < 24) pushes.push(p); };
    const api = { gl, program, target, drop, draw, push, lastTouched: -10, get aspect() { return aspect; }, get surface() { return grids[0]; } };
    let last = null;
    const locate = (e) => {
      const b = stage.getBoundingClientRect();
      return [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height];
    };
    addEventListener('pointermove', (e) => {
      if (!awake) { last = null; return; }
      const at = locate(e);
      if (last && at[1] > -0.05 && at[1] < 1.05) {
        const moved = Math.hypot((at[0] - last[0]) * aspect, at[1] - last[1]);
        if (moved < 0.0005) return;
        push(...last, ...at, WATER.pointerPush * Math.min(1, moved / 0.03), WATER.pointerSize);
        api.lastTouched = performance.now() / 1000;
      }
      last = at;
    }, { passive: true });
    area.addEventListener('pointerdown', (e) => {
      const at = locate(e);
      last = at;
      push(...at, ...at, WATER.tapPush, WATER.pointerSize * 1.5);
      api.lastTouched = performance.now() / 1000;
    }, { passive: true });
    const forget = () => { last = null; };
    document.documentElement.addEventListener('pointerleave', forget);
    addEventListener('pointercancel', forget);
    addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') forget(); });

    function step() {
      const push = pushes.shift();
      gl.useProgram(sim.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, grids[0].tex);
      gl.uniform1i(sim.u.prev, 0);
      gl.uniform2f(sim.u.cell, 1 / grids[0].w, 1 / grids[0].h);
      gl.uniform1f(sim.u.aspect, aspect);
      gl.uniform1f(sim.u.push, push ? push[4] : 0);
      if (push) {
        gl.uniform4f(sim.u.stroke, push[0], push[1], push[2], push[3]);
        gl.uniform1f(sim.u.size, push[5]);
      }
      draw(grids[1].fb, grids[1].w, grids[1].h);
      grids.reverse();
    }

    function render(now) {
      gl.useProgram(view.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, grids[0].tex);
      gl.uniform1i(view.u.water, 0);
      gl.uniform2f(view.u.cell, 1 / grids[0].w, 1 / grids[0].h);
      gl.uniform2f(view.u.res, canvas.width, canvas.height);
      uniforms(gl, view.u, now);
      draw(null, canvas.width, canvas.height);
    }

    /* Slower graphics chips get fewer pixels, but only while that really helps */
    let frames = 0, spent = 0, slowest = 0, settled = false;
    function tune(delta) {
      if (settled || !delta || delta > 0.2) return;
      spent += delta;
      if (++frames < 45) return;
      const average = spent / frames;
      frames = spent = 0;
      if (slowest && average > slowest * 0.93) { quality /= 0.8; settled = true; resize(); return; }
      if (average < 1 / 52 || quality < 0.6) { settled = true; return; }
      slowest = average;
      quality *= 0.8;
      resize();
    }

    let raf = 0, before = 0, owed = 0, born = 0, onScreen = false, dead = false;
    function frame(ms) {
      raf = requestAnimationFrame(frame);
      const now = ms / 1000, delta = before ? now - before : 0;
      if (!grids.length) return;
      if (!born) born = now;
      if (now - born > 1.6) tune(delta);
      before = now;
      owed = Math.min(owed + delta, 0.05);
      if (tick) tick(now, Math.min(delta, 0.05));
      for (const dt = 1 / WATER.stepsPerSecond; owed >= dt; owed -= dt) step();
      render(now);
    }
    const wake = () => {
      awake = onScreen && !document.hidden && !dead;
      if (awake && !raf) { before = 0; raf = requestAnimationFrame(frame); }
      if (!awake && raf) { cancelAnimationFrame(raf); raf = 0; }
    };
    api.start = () => {
      resize();
      new ResizeObserver(resize).observe(stage);
      new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; wake(); }).observe(stage);
      document.addEventListener('visibilitychange', wake);
      canvas.addEventListener('webglcontextlost', () => { dead = true; wake(); if (lost) lost(); });
    };
    return api;
  };
})();