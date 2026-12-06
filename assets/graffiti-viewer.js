// NTA graffiti viewer: draws a piece from its art.json (nta-graffiti-art v1, SGW1 strokes) and animates the
// finishes like the VRChat wall shader (SnarlGraffitiWall.shader): chrome reflection, holo rainbow, glitter
// flakes, neon glow. Strokes are drawn once on the CPU (same rules as Format/WallRenderer.cs and
// Gallery/app/render.py, plus a finish mask like SnarlGraffitiStamp.cginc); WebGL then shades every frame.
// Mouse / touch tilts the "view", and without input it sways slowly by itself. Published to the Pages site as
// assets/graffiti-viewer.js. No dependencies.
"use strict";

(function () {
  // ------------------------------------------------------------------ SGW1
  function b64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function decode(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 12 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== "SGW1") throw new Error("not an SGW1 wall");
    const count = dv.getInt32(4, true), wMm = dv.getUint16(8, true), hMm = dv.getUint16(10, true);
    const a = new Uint32Array(count), b = new Uint32Array(count), c = new Uint32Array(count);
    let p = 12, pb = 0, pc = 0;
    for (let i = 0; i < count; i++) {
      if (p + 5 > bytes.length) throw new Error("wall data truncated");
      const flag = bytes[p];
      a[i] = dv.getUint32(p + 1, true);
      let q = p + 5;
      if (flag & 1) { pb = dv.getUint32(q, true); q += 4; }
      if (flag & 2) { pc = dv.getUint32(q, true); q += 4; }
      b[i] = pb; c[i] = pc; p = q;
    }
    return { wMm, hMm, count, a, b, c };
  }

  // ------------------------------------------------------------------ coverage (port of sgCoverage, metres)
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  function capsule(px, py, ax, ay, bx, by) {
    const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
    const h = clamp((pax * bax + pay * bay) / Math.max(bax * bax + bay * bay, 1e-10), 0, 1);
    return Math.hypot(pax - bax * h, pay - bay * h);
  }
  function star(px, py, r, rf) {
    const k1x = 0.809016994375, k1y = -0.587785252292, k2x = -k1x, k2y = k1y;
    px = Math.abs(px);
    const d1 = 2 * Math.max(k1x * px + k1y * py, 0); px -= d1 * k1x; py -= d1 * k1y;
    const d2 = 2 * Math.max(k2x * px + k2y * py, 0); px -= d2 * k2x; py -= d2 * k2y;
    px = Math.abs(px); py -= r;
    const bax = rf * -k1y, bay = rf * k1x - 1;
    const h = clamp((px * bax + py * bay) / (bax * bax + bay * bay), 0, r);
    return Math.hypot(px - bax * h, py - bay * h) * Math.sign(py * bax - px * bay);
  }
  function heart(px, py) {
    px = Math.abs(px);
    if (py + px > 1) return Math.hypot(px - 0.25, py - 0.75) - 0.35355339;
    const m = 0.5 * Math.max(px + py, 0), qx = px - m, qy = py - m;
    return Math.sqrt(Math.min(px * px + (py - 1) * (py - 1), qx * qx + qy * qy)) * Math.sign(px - py);
  }
  function coverage(px, py, ax, ay, bx, by, radius, prm, nozzle, drip, connect, sn, cs, dx, dy) {
    const r = Math.max(radius, 0.0015);
    if (drip) {
      const len = Math.max(prm, 0.004), ex = bx + dx * len, ey = by + dy * len;
      if (connect) { const rr = r * 0.55; return 1 - smooth(rr * 0.8, rr, capsule(px, py, bx, by, ex, ey)); }
      const pbx = px - bx, pby = py - by, ebx = ex - bx, eby = ey - by;
      const t = clamp((pbx * ebx + pby * eby) / Math.max(ebx * ebx + eby * eby, 1e-10), 0, 1);
      const d = Math.hypot(pbx - ebx * t, pby - eby * t);
      const rt = r * (0.62 + (0.48 - 0.62) * t) * (1 + 0.6 * clamp(1 - t * 6, 0, 1));
      const body = 1 - smooth(rt * 0.8, rt, d);
      const qx = px - ex, qy = py - ey;
      let along = qx * dx + qy * dy; const across = qx * -dy + qy * dx;
      along = along > 0 ? along / 1.25 : along * 1.15;
      const br = r * 0.85, bead = 1 - smooth(br * 0.8, br, Math.hypot(across, along));
      return clamp(Math.max(body, bead), 0, 1);
    }
    if (nozzle === 0) return 1 - smooth(r * 0.6, r, capsule(px, py, ax, ay, bx, by));
    if (nozzle === 1) return 1 - smooth(r * 0.3, r, capsule(px, py, ax, ay, bx, by));
    if (nozzle === 2) {
      const x0 = px - ax, y0 = py - ay, x1 = bx - ax, y1 = by - ay;
      const pax = cs * x0 + sn * y0, pay = (-sn * x0 + cs * y0) / 0.22;
      const bax = cs * x1 + sn * y1, bay = (-sn * x1 + cs * y1) / 0.22;
      return 1 - smooth(r * 0.35, r, capsule(pax, pay, 0, 0, bax, bay));
    }
    const x0 = px - bx, y0 = py - by, qx = cs * x0 + sn * y0, qy = -sn * x0 + cs * y0;
    if (nozzle === 3) return 1 - smooth(-r * 0.05, r * 0.05, star(qx, qy, r * 0.95, 0.45));
    const s = r * 1.35;
    return 1 - smooth(-r * 0.05, r * 0.05, heart(qx / s, qy / s + 0.5) * s);
  }

  // ------------------------------------------------------------------ CPU raster: colour + finish mask
  function raster(w, maxEdge) {
    const mu = Math.max(0.01, w.wMm / 1000), mv = Math.max(0.01, w.hMm / 1000);
    let ppm = Math.min(300, maxEdge / Math.max(mu, mv));
    let area = 0;
    for (let i = 0; i < w.count; i++) {
      const c = w.c[i], kind = (c >>> 24) & 3;
      if (kind >= 2) continue;
      const e = (c & 0xff) * 0.002 * 1.6 + 0.002, extra = kind === 1 ? ((c >>> 8) & 0xff) * 0.004 : 0.01;
      area += (2 * e + 0.01) * (2 * e + extra);
    }
    const budget = 80e6;
    if (area * ppm * ppm > budget) ppm = Math.max(20, Math.sqrt(budget / area));
    const W = Math.max(1, Math.round(mu * ppm)), H = Math.max(1, Math.round(mv * ppm));
    const N = W * H;
    const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), A = new Float32Array(N);
    const F = new Float32Array(N * 4);
    const lastU = new Float32Array(16), lastV = new Float32Array(16), lastOk = new Uint8Array(16);
    const dx = 0, dy = -1;
    for (let i = 0; i < w.count; i++) {
      const a = w.a[i], b = w.b[i], c = w.c[i];
      const kind = (c >>> 24) & 3;
      if (kind >= 2) continue;
      const inkA = ((b >>> 24) & 0xff) / 255;
      if (inkA <= 0.0001) continue;
      const u = ((a & 0xffff) / 65535) * mu, v = (((a >>> 16) & 0xffff) / 65535) * mv;
      const can = (c >>> 26) & 15, nozzle = (c >>> 16) & 7, finish = (c >>> 19) & 7;
      const erase = ((c >>> 22) & 1) === 1, connect = ((c >>> 23) & 1) === 1;
      const radius = (c & 0xff) * 0.002, ang = (c >>> 8) & 0xff, drip = kind === 1;
      let au = u, av = v, prm;
      if (drip) prm = ang * 0.004;
      else {
        prm = (ang / 256) * Math.PI * 2;
        if (connect && lastOk[can] && nozzle <= 2) { au = lastU[can]; av = lastV[can]; }
        lastU[can] = u; lastV[can] = v; lastOk[can] = 1;
      }
      const sn = Math.sin(prm), cs = Math.cos(prm);
      const ext = radius * 1.6 + 0.002;
      let loU = Math.min(au, u) - ext, hiU = Math.max(au, u) + ext, loV = Math.min(av, v) - ext, hiV = Math.max(av, v) + ext;
      if (drip) { const eu = u + dx * prm, ev = v + dy * prm; loU = Math.min(loU, eu - ext); hiU = Math.max(hiU, eu + ext); loV = Math.min(loV, ev - ext); hiV = Math.max(hiV, ev + ext); }
      const x0 = Math.max(0, Math.floor(loU * ppm)), x1 = Math.min(W - 1, Math.ceil(hiU * ppm));
      const y0 = Math.max(0, Math.floor(loV * ppm)), y1 = Math.min(H - 1, Math.ceil(hiV * ppm));
      if (x0 > x1 || y0 > y1) continue;
      const ir = (b & 0xff) / 255, ig = ((b >>> 8) & 0xff) / 255, ib = ((b >>> 16) & 0xff) / 255;
      const oh = [finish === 1 ? 1 : 0, finish === 2 ? 1 : 0, finish === 3 ? 1 : 0, finish === 4 ? 1 : 0];
      for (let py = y0; py <= y1; py++) {
        const pv = (py + 0.5) / ppm, row = (H - 1 - py) * W;        // row 0 = top of the wall
        for (let px = x0; px <= x1; px++) {
          const k = clamp(inkA * coverage((px + 0.5) / ppm, pv, au, av, u, v, radius, prm, nozzle, drip, connect, sn, cs, dx, dy), 0, 1);
          if (k <= 0.0001) continue;
          const j = row + px, f = j * 4;
          if (erase && !drip) {
            A[j] *= 1 - k;
            F[f] *= 1 - k; F[f + 1] *= 1 - k; F[f + 2] *= 1 - k; F[f + 3] *= 1 - k;
            continue;
          }
          const keep = A[j] * (1 - k), na = k + keep, inv = 1 / Math.max(na, 1e-5);
          R[j] = (ir * k + R[j] * keep) * inv; G[j] = (ig * k + G[j] * keep) * inv; B[j] = (ib * k + B[j] * keep) * inv; A[j] = na;
          for (let q = 0; q < 4; q++) F[f + q] += (oh[q] - F[f + q]) * k;
        }
      }
    }
    const paint = new Uint8Array(N * 4), fin = new Uint8Array(N * 4);
    for (let j = 0; j < N; j++) {
      paint[j * 4] = R[j] * 255 + 0.5; paint[j * 4 + 1] = G[j] * 255 + 0.5; paint[j * 4 + 2] = B[j] * 255 + 0.5;
      paint[j * 4 + 3] = clamp(A[j], 0, 1) * 255 + 0.5;
      for (let q = 0; q < 4; q++) fin[j * 4 + q] = clamp(F[j * 4 + q], 0, 1) * 255 + 0.5;
    }
    // Neon halo: the neon paint blurred at quarter size (two box passes), added in the shader as glow.
    const gw = Math.max(1, W >> 2), gh = Math.max(1, H >> 2);
    let glow = new Float32Array(gw * gh * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const j = y * W + x, n = fin[j * 4 + 1] / 255 * (paint[j * 4 + 3] / 255);
      if (n <= 0) continue;
      const g = ((y >> 2) * gw + (x >> 2)) * 3;
      glow[g] += R[j] * n / 16; glow[g + 1] += G[j] * n / 16; glow[g + 2] += B[j] * n / 16;
    }
    const rad = Math.max(2, Math.round(gw / 90));
    for (let pass = 0; pass < 2; pass++) glow = boxBlur(boxBlur(glow, gw, gh, rad, true), gw, gh, rad, false);
    const glow8 = new Uint8Array(gw * gh * 4);
    for (let j = 0; j < gw * gh; j++) {
      glow8[j * 4] = clamp(glow[j * 3] * 3, 0, 1) * 255; glow8[j * 4 + 1] = clamp(glow[j * 3 + 1] * 3, 0, 1) * 255;
      glow8[j * 4 + 2] = clamp(glow[j * 3 + 2] * 3, 0, 1) * 255; glow8[j * 4 + 3] = 255;
    }
    return { W, H, paint, fin, glow: glow8, gw, gh, ppm, metresU: mu, metresV: mv };
  }

  function boxBlur(src, w, h, r, horizontal) {
    const out = new Float32Array(src.length), n = 2 * r + 1;
    const len = horizontal ? w : h, lines = horizontal ? h : w;
    for (let l = 0; l < lines; l++) {
      for (let ch = 0; ch < 3; ch++) {
        let acc = 0;
        const at = (i) => { i = clamp(i, 0, len - 1); return ((horizontal ? l * w + i : i * w + l) * 3) + ch; };
        for (let i = -r; i <= r; i++) acc += src[at(i)];
        for (let i = 0; i < len; i++) {
          out[at(i)] = acc / n;
          acc += src[at(i + r + 1)] - src[at(i - r)];
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ WebGL shading (port of the wall finishes)
  const VS = "attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
  const FS = `precision highp float;
varying vec2 uv;
uniform sampler2D uPaint,uFin,uGlow;
uniform vec3 uView;uniform float uTime,uPulse,uFlake;uniform vec2 uMetres;
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);}
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.);}
vec3 chromeEnv(vec3 r){
 vec3 env=mix(vec3(.015,.015,.02),vec3(.3,.34,.42),smoothstep(-.1,.6,r.y));
 env+=2.8*exp(-pow((r.y-.06)/.03,2.));env+=1.3*exp(-pow((r.y-.34)/.025,2.));env+=.9*exp(-pow((r.y+.2)/.03,2.));
 env+=2.*pow(max(dot(r,normalize(vec3(.45,.75,.35))),0.),90.);return env;}
vec4 flakes(vec2 u,vec3 view,float scale,float density,float sharp){
 vec2 grid=u*vec2(scale,scale*uMetres.y/uMetres.x);vec2 cell=floor(grid);
 vec2 seed=fract(sin(vec2(dot(cell,vec2(127.1,311.7)),dot(cell,vec2(269.5,183.3))))*43758.5453);
 float third=fract(seed.x*7.13+seed.y*3.71);vec2 q=fract(grid)-(.23+seed*.54);
 float radius=mix(.09,.19,third);float diamond=abs(q.x)+abs(q.y);
 float site=(1.-smoothstep(radius-.04,radius+.04,diamond))*step(1.-density,third);
 vec3 facet=normalize(vec3((seed-.5)*1.35,1.));
 float tw=.55+.45*sin(uTime*(3.+seed.x*5.)+third*40.);
 float glint=site*pow(max(dot(view,facet),0.),sharp)*tw;
 return vec4(site,glint,seed-.5);}
void main(){
 vec2 tuv=vec2(uv.x,uv.y);
 vec4 paint=texture2D(uPaint,tuv);float a=paint.a;
 vec3 wall=vec3(.16,.16,.175)*(.85+.3*vnoise(uv*uMetres*14.))*(.9+.1*vnoise(uv*uMetres*60.));
 vec3 col=mix(wall,paint.rgb,a);vec3 emit=vec3(0.);
 vec4 f=texture2D(uFin,tuv)*a;
 vec3 view=normalize(uView);
 if(f.b>.001){
  vec3 N=vec3(0.,0.,1.);vec3 R=reflect(-view,N);
  vec2 pu=vec2(uv.x,1.-uv.y);
  float rip=vnoise(pu*vec2(40.,12.5))*2.-1.,wave=vnoise(pu*vec2(9.,2.8)+uTime*.05)*2.-1.;
  R=normalize(R+vec3(wave*.08,rip*.16+wave*.14,0.));
  vec3 tint=mix(vec3(1.),clamp(paint.rgb*1.3+.08,0.,1.),.6);
  col=mix(col,paint.rgb*.35,f.b*.6);emit+=chromeEnv(R)*tint*f.b*.75;}
 if(f.a>.001){
  float h=fract(dot(view,vec3(.6,.8,.3))*1.7+uv.x*3.1+(1.-uv.y)*1.9+uTime*.06);
  vec3 holo=mix(paint.rgb,hue(h),.65);col=mix(col,holo,f.a);emit+=holo*f.a*.3;}
 if(f.r>.001){
  vec2 pu=vec2(uv.x,1.-uv.y);
  vec4 fine=flakes(pu,view,uFlake*uMetres.x/8.,.55,24.);vec4 acc=flakes(pu+vec2(.173,.491),view,uFlake*.47*uMetres.x/8.,.2,40.);
  float fl=clamp(fine.x+acc.x,0.,1.),sp=clamp(fine.y+acc.y*1.35,0.,1.);
  vec3 silver=mix(paint.rgb,vec3(1.),.82);
  col=mix(col,mix(paint.rgb*.86,silver,sp),f.r*fl);emit+=silver*f.r*sp*1.7;}
 if(f.g>.001) emit+=paint.rgb*f.g*(.9+.9*uPulse);
 vec3 glow=texture2D(uGlow,tuv).rgb*(.8+.8*uPulse);
 vec3 c=col*.95+emit+glow;
 c=1.-exp(-c*1.15);
 gl_FragColor=vec4(pow(c,vec3(.95)),1.);}`;

  function shader(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
    return s;
  }
  function texture(gl, unit, w, h, data, linear) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const f = linear ? gl.LINEAR : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // Draws art (parsed art.json) into canvas and animates it. Returns a stop() function.
  function show(canvas, art, opts) {
    opts = opts || {};
    const wall = decode(b64(art.data));
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const r = raster(wall, opts.maxEdge || (small ? 1400 : 2400));
    canvas.width = r.W; canvas.height = r.H;
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) return fallback2d(canvas, r);
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link error");
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    texture(gl, 0, r.W, r.H, r.paint, true); texture(gl, 1, r.W, r.H, r.fin, false); texture(gl, 2, r.gw, r.gh, r.glow, true);
    gl.uniform1i(gl.getUniformLocation(prog, "uPaint"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "uFin"), 1);
    gl.uniform1i(gl.getUniformLocation(prog, "uGlow"), 2);
    gl.uniform2f(gl.getUniformLocation(prog, "uMetres"), r.metresU, r.metresV);
    // flakes across an 8 m wall: the world uses 1400 (seen up close); on a web page about 1 flake per 5 screen px
    gl.uniform1f(gl.getUniformLocation(prog, "uFlake"), Math.max(250, Math.min(1400, (canvas.clientWidth || 1200) / 5 * 8 / r.metresU)));
    const uView = gl.getUniformLocation(prog, "uView"), uTime = gl.getUniformLocation(prog, "uTime"), uPulse = gl.getUniformLocation(prog, "uPulse");
    gl.viewport(0, 0, r.W, r.H);

    // view: pointer position over the canvas tilts it; otherwise a slow sway keeps the finishes moving
    let tx = 0, ty = 0, lastInput = -1e9, run = true;
    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function point(cx, cy) {
      const b = canvas.getBoundingClientRect();
      tx = clamp(((cx - b.left) / b.width) * 2 - 1, -1.2, 1.2); ty = clamp(((cy - b.top) / b.height) * 2 - 1, -1.2, 1.2);
      lastInput = performance.now();
    }
    canvas.addEventListener("pointermove", (e) => point(e.clientX, e.clientY));
    canvas.addEventListener("touchmove", (e) => { if (e.touches[0]) point(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
    let vx = 0, vy = 0;
    const bpm = opts.bpm || 124;
    function frame(now) {
      if (!run) return;
      const t = now / 1000;
      const idle = now - lastInput > 2500;
      const gx = idle ? Math.sin(t * 0.37) * 0.7 : tx, gy = idle ? Math.sin(t * 0.23 + 1) * 0.45 : ty;
      vx += (gx - vx) * 0.08; vy += (gy - vy) * 0.08;
      gl.uniform3f(uView, vx * 0.55, -vy * 0.45, 1);
      gl.uniform1f(uTime, still ? 0 : t);
      const beat = (t * bpm / 60) % 1;
      gl.uniform1f(uPulse, still ? 0.3 : Math.exp(-beat * 5));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return () => { run = false; };
  }

  function fallback2d(canvas, r) {
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(r.W, r.H);
    for (let j = 0; j < r.W * r.H; j++) {
      const a = r.paint[j * 4 + 3] / 255;
      for (let q = 0; q < 3; q++) img.data[j * 4 + q] = r.paint[j * 4 + q] * a + 42 * (1 - a);
      img.data[j * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return () => {};
  }

  window.NtaGraffitiViewer = { show, decode, raster };
})();
