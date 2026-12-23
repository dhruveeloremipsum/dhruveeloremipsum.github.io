/* The hero: a moon and its sky, seen through water (see water.js).
   The moon surface itself is assets/moon.webp, painted by tools/paint-moon.ps1 */
(() => {
  'use strict';

  const REFRACTION = 1.0;  // how far ripples bend the picture
  const IDLE_EVERY = 5.5;  // seconds between small drops when nobody is touching it

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const hero = document.getElementById('hero');
  const slot = document.getElementById('moon-slot');
  const stillMoon = () => document.documentElement.classList.add('no-water');

  buildStrip();
  const image = new Image();
  image.src = 'assets/moon.webp';
  image.decode().then(() => startMoon(image)).catch((err) => {
    console.warn('Showing the still moon:', err.message);
    stillMoon();
  });

  /* ---------- Moving strip: the line repeats, separated by the lunar phases ---------- */
  function buildStrip() {
    const track = document.querySelector('.strip-track');
    const group = track.querySelector('.strip-group');
    const text = group.textContent.trim();
    const phase = (i) => {
      // Lit area = half disc plus or minus an ellipse. 0 new, 4 full.
      const a = (i / 8) * Math.PI * 2;
      const rx = Math.abs(Math.cos(a)) * 5;
      const waxing = i <= 4;
      const outer = waxing ? 1 : 0;
      const gibbous = Math.cos(a) < 0;
      const inner = gibbous ? outer : 1 - outer;
      return `<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="currentColor" opacity=".28"/>` +
        `<path fill="currentColor" d="M6 1A5 5 0 0 ${outer} 6 11A${rx.toFixed(2)} 5 0 0 ${inner} 6 1Z"/></svg>`;
    };
    group.innerHTML = Array.from({ length: 32 }, (_, i) =>
      `<span class="strip-item"${i ? ' aria-hidden="true"' : ''}>${text}${phase(i % 8)}</span>`).join('');
    const copy = group.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    track.append(copy);
  }

  /* ---------- Moon ---------- */
  function startMoon(image) {
    const VIEW = `#version 300 es
    precision highp float;
    in vec2 uv; out vec4 o;
    uniform sampler2D water, moon; uniform vec2 cell, res; uniform vec3 disc; uniform float bend, dawn;
    float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x+q.y)*q.z); }
    float H(vec2 d){ return texture(water, uv + d*cell).x; }

    // p is in units of hero height; disc = moon centre and radius in the same units
    vec3 sky(vec2 p){
      float d = max(length(p - disc.xy) / disc.z - 1., 0.);
      vec3 night = vec3(.078,.125,.245), dusk = vec3(.255,.365,.625), halo = vec3(.60,.715,.93);
      vec3 c = mix(night, dusk, exp(-d*.72));
      c = mix(c, halo, .74*exp(-d*3.6));
      return c + vec3(.80,.88,1.) * .42 * exp(-d*17.);
    }
    vec3 lunar(vec2 q){
      float t = texture(moon, q/1.01*.5 + .5).r;
      vec3 c = mix(vec3(.40,.46,.59), vec3(.985,.99,1.), smoothstep(.30, 1.02, t));
      float r = length(q);
      c += vec3(.75,.86,1.) * .30 * smoothstep(.70, 1., r) * smoothstep(.70, 1., r);                 // light wrapping the limb
      c += vec3(1.,.99,.97) * .13 * exp(-dot(q-vec2(.2,-.22), q-vec2(.2,-.22))*3.2);
      return c;
    }
    vec3 scene(vec2 p){
      vec2 q = (p - disc.xy) / disc.z;
      float px = 2.2 / (res.y * disc.z);
      vec3 c = sky(p);
      float r = length(q);
      vec2 g = p * 46.; vec2 id = floor(g);                                  // sparse, faint stars
      float s = hash(id);
      if (s > .955) {
        vec2 at = .2 + .6*vec2(hash(id+7.), hash(id+19.));
        c += (.18 + .5*hash(id+3.)) * smoothstep(.045, .0, distance(fract(g), at)) * smoothstep(1.15, 2.2, r);
      }
      return mix(c, lunar(q), 1. - smoothstep(1. - px, 1. + px, r));
    }
    void main(){
      vec2 p = vec2(uv.x * res.x / res.y, uv.y);
      float r = H(vec2(1,0)), l = H(vec2(-1,0)), t = H(vec2(0,1)), b = H(vec2(0,-1));
      vec2 g = vec2(r - l, t - b) * .5;
      float curve = r + l + t + b - 4.*H(vec2(0));
      vec2 off = g * bend;
      off /= 1. + length(off) * 7.;                                          // keep big splashes graceful
      vec3 c = scene(p + off);

      float lit = exp(-max(length(p - disc.xy)/disc.z - 1., 0.) * 1.5);
      vec3 n = normalize(vec3(-g*7., 1.));
      float glint = pow(max(dot(n, normalize(vec3(-.42,.62,.66))), 0.), 26.);
      c += vec3(.80,.89,1.) * glint * .55 * lit;
      c *= 1. + clamp(-curve*2.4, -.22, .30) * lit;                          // crests focus light, troughs lose it

      c = mix(vec3(.0863,.1373,.2471), c, smoothstep(0., .30, uv.y));        // settle into the work section's colour
      c *= dawn;
      c += (hash(gl_FragCoord.xy) - .5) * .022;                              // fine grain, also hides banding
      o = vec4(c, 1.);
    }`;

    let disc = [0.5, 0.6, 0.25], born = 0, nextDrop = 0, moon;

    const water = createWater({
      canvas: document.getElementById('water'),
      stage: hero,
      fragment: VIEW,
      lost: stillMoon,
      layout(box) {
        const s = slot.getBoundingClientRect();
        const diameter = Math.min(s.height * 0.72, s.width * 0.74);
        disc = [
          (s.left - box.left + s.width / 2) / box.height,
          1 - (s.top - box.top + s.height * 0.54) / box.height,
          diameter / 2 / box.height
        ];
      },
      tick(now) {
        if (!born) { born = now; nextDrop = now + 0.7; }
        if (reducedMotion.matches || now < nextDrop) return;
        nextDrop = now + IDLE_EVERY;
        if (now - water.lastTouched < 2.5) return;
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.6 * disc[2];
        const x = (disc[0] + Math.cos(a) * r) / water.aspect, y = disc[1] + Math.sin(a) * r;
        water.push(x, y, x, y, 0.8, 0.034);
      },
      uniforms(gl, u, now) {
        const t = reducedMotion.matches ? 1 : Math.min(1, (now - born) / 1.6);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, moon);
        gl.uniform1i(u.moon, 1);
        gl.uniform3f(u.disc, ...disc);
        gl.uniform1f(u.bend, REFRACTION);
        gl.uniform1f(u.dawn, 0.25 + 0.75 * (1 - Math.pow(1 - t, 3)));
      }
    });

    const gl = water.gl;
    moon = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, moon);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    water.start();
  }
})();