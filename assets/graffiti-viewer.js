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
  // Brush stamps for nozzles 5-7 (2x2 atlas, red channel; = the world's Generated/BrushAtlas.png).
  // Kept in step by tests/tools/embed_brush_atlas.py.
  const BRUSH_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAYAAAD0eNT6AAAgAElEQVR4Ae3dO5rcxn434Ob5TmBHPlwBxRWcw8wZD1dAKXQkMnQkcQUSQ0cSVyBqBSRDRxJXIGkFklZAOXM2H35j9XA47O5BoXEpFN56niH7UgCq3ioAfxQufWe32110fxIBAtsUuLPNaqs1AQJ/QUCAAAECBAhsT0AAsL02V2MCBAgQILATAOgEBAgQIEBggwICgA02uioTIECAAAEBgD5AgAABAgQ2KCAA2GCjqzIBAgQIEBAA6AMECBAgQGCDAgKADTa6KhMgQIAAAQGAPkCAAAECBDYoIADYYKOrMgECBAgQEADoAwQIECBAYIMCAoANNroqEyBAgAABAYA+QIAAAQIENiggANhgo6syAQIECBAQAOgDBAgQIEBggwICgA02uioTIECAAAEBgD5AgAABAgQ2KCAA2GCjqzIBAgQIEBAA6AMECBAgQGCDAgKADTa6KhMgQIAAAQGAPkCAAAECBDYoIADYYKOrMgECBAgQEADoAwQIECBAYIMCAoANNroqEyBAgAABAYA+QIAAAQIENiggANhgo6syAQIECBAQAOgDBAgQIEBggwJ/XbLOn3zyye7TTz/dPX78eMliWDaBRQTevHmze/369e63335bZPkWSoDAtgXudNW/WILgyZMnu2+++Wb3t7/9bYnFWyaBKgT++OOP3bNnz3YvX75cqjzZBkgECGxQYJEAIDv/7777boPcqkzgsMDTp0+XCgIEAIebxKcEmheYPQDIsP9PP/3kyL/5rqWCJQIZCXjw4MESpwMEACUNJS+BhgRmvwgw5/wN+zfUg1RlFIGsE1k3JAIECMwlMHsA4IK/uZrWctYmYN1YW4spL4F1C8weAKybS+kJECBAgEAbAgKANtpRLQgQIECAQJGAAKCIS2YCBAgQINCGgACgjXZUCwIECBAgUCQgACjikpkAAQIECLQhIABoox3VggABAgQIFAkIAIq4ZCZAgAABAm0ICADaaEe1IECAAAECRQICgCIumQkQIECAQBsCAoA22lEtCBAgQIBAkYAAoIhLZgIECBAg0IaAAKCNdlQLAgQIECBQJCAAKOKSmQABAgQItCEgAGijHdWCAAECBAgUCQgAirhkJkCAAAECbQgIANpoR7UgQIAAAQJFAgKAIi6ZCRAgQIBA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WhYQALTcuupGgAABAgSOCAgAjsD4mAABAgQItCwgAGi5ddWNAAECBAgcERAAHIHxMQECBAgQaFlAANBy66obAQIECBA4IiAAOALjYwIECBAg0LKAAKDl1lU3AgQIECBwREAAcATGxwQIECBAoGUBAUDLratuBAgQIEDgiIAA4AiMjwkQIECAQMsCAoCWW1fdCBAgQIDAEYE73ecXR77zMQECBAgQINCogBGARhtWtQgQIECAwCkBAcApHd8RIECAAIFGBQQAjTasahEgQIAAgVMCAoBTOr4jQIAAAQKNCggAGm1Y1SJAgAABAqcEBACndHxHgAABAgQaFRAANNqwqkWAAAECBE4JCABO6fiOAAECBAg0KiAAaLRhVYsAAQIECJwSEACc0vEdAQIECBBoVEAA0GjDqhYBAgQIEDglIAA4peM7AgQIECDQqIAAoNGGVS0CBAgQIHBKQABwSsd3BAgQIECgUQEBQKMNq1oECBAgQOCUgADglI7vCBAgQIBAowICgEYbVrUIECBAgMApAQHAKR3fESBAgACBRgUEAI02rGoRIECAAIFTAgKAUzq+I0CAAAECjQoIABptWNUiQIAAAQKnBAQAp3R8R4AAAQIEGhUQADTasKpFgAABAgROCQgATun4jgABAgQINCogAGi0YVWLAAECBAicEhAAnNLxHQECBAgQaFRAANBow6oWAQIECBA4JSAAOKXjOwIECBAg0KiAAKDRhlUtAgQIECBwSkAAcErHdwQIECBAoFGBvzZaL9XagMAnn3yyy1/Sjz/+ePm/fwgQIECgn4ARgH5OclUk8Le//W33ww8/7H799dfL//P63bt3u08//bSiUioKAQIE6ha40xXvou4iKh2B9wL7nf8//vGP9x9ee/X06dPdy5cvr33iJQECBAgcEhAAHFLxWbUC33333e7JkydHy/fHH3/s7t+/v8v/EgECBAgcF3AK4LiNbyoU+Oc//3myVBkhcCrgJJEvCRAgcCkgANARViWwv+jvVKH75Dk1ve8IECCwBQEBwBZauaE6/vbbb7fWpk+eW2ciAwECBBoXcBtg4w18qnq5kC5/OWK+d+/e5f838+dc+i+//HJ5Tv3nn3/e5W/J8+vff//97quvvrpZzKv3Kdvr16+v3ntBgAABAscFcheAvw0YdDv7i6+//vqiu23u4pzU3X530V2Md9Gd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";
  const BRUSH_SIZE = 512;
  let brushAtlas = null, brushLoading = null;
  function loadBrushes() {
    if (brushAtlas || !BRUSH_PNG) return Promise.resolve(brushAtlas);
    if (!brushLoading) brushLoading = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement("canvas"); cv.width = BRUSH_SIZE; cv.height = BRUSH_SIZE;
        const ctx = cv.getContext("2d"); ctx.drawImage(img, 0, 0, BRUSH_SIZE, BRUSH_SIZE);
        const d = ctx.getImageData(0, 0, BRUSH_SIZE, BRUSH_SIZE).data, t = new Float32Array(BRUSH_SIZE * BRUSH_SIZE);
        for (let y = 0; y < BRUSH_SIZE; y++) for (let x = 0; x < BRUSH_SIZE; x++) t[(BRUSH_SIZE - 1 - y) * BRUSH_SIZE + x] = d[(y * BRUSH_SIZE + x) * 4] / 255;   // row 0 = bottom
        brushAtlas = t; resolve(t);
      };
      img.onerror = () => resolve(null);   // no brushes: stamps 5-7 are skipped, the rest still draws
      img.src = BRUSH_PNG;
    });
    return brushLoading;
  }
  function brushSample(u, v) {   // GPU-style bilinear, clamp, v up
    const t = brushAtlas, S = BRUSH_SIZE;
    const x = clamp(u * S - 0.5, 0, S - 1), y = clamp(v * S - 0.5, 0, S - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, S - 1), y1 = Math.min(y0 + 1, S - 1), fx = x - x0, fy = y - y0;
    const top = t[y0 * S + x0] * (1 - fx) + t[y0 * S + x1] * fx, bot = t[y1 * S + x0] * (1 - fx) + t[y1 * S + x1] * fx;
    return top * (1 - fy) + bot * fy;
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
    if (nozzle >= 5) {   // texture brush stamp (atlas slot nozzle-5), turned like the can
      if (!brushAtlas) return 0;
      const bu = qx / r, bv = qy / r;
      if (Math.abs(bu) > 1 || Math.abs(bv) > 1) return 0;
      const slot = nozzle - 5;
      return brushSample(((slot % 2) + bu * 0.5 + 0.5) * 0.5, (Math.floor(slot / 2) + bv * 0.5 + 0.5) * 0.5);
    }
    const s = r * 1.35;
    return 1 - smooth(-r * 0.05, r * 0.05, heart(qx / s, qy / s + 0.5) * s);
  }

  // ------------------------------------------------------------------ CPU raster: colour + finish mask
  // Split in steps so a timelapse can draw the samples a chunk at a time with exactly the same result:
  // rasterBegin (size + empty buffers), rasterStep (samples from..to-1), rasterPack (8-bit textures + neon glow).
  function rasterBegin(w, maxEdge) {
    const mu = Math.max(0.01, w.wMm / 1000), mv = Math.max(0.01, w.hMm / 1000);
    let ppm = Math.min(300, maxEdge / Math.max(mu, mv));
    let area = 0;
    for (let i = 0; i < w.count; i++) {
      const c = w.c[i], kind = (c >>> 24) & 3;
      if (kind >= 2 || ((c >>> 30) & 1)) continue;
      const e = (c & 0xff) * 0.002 * 1.6 + 0.002, extra = kind === 1 ? ((c >>> 8) & 0xff) * 0.004 : 0.01;
      area += (2 * e + 0.01) * (2 * e + extra);
    }
    const budget = 80e6;
    if (area * ppm * ppm > budget) ppm = Math.max(20, Math.sqrt(budget / area));
    const W = Math.max(1, Math.round(mu * ppm)), H = Math.max(1, Math.round(mv * ppm));
    const N = W * H;
    return {
      wall: w, W, H, N, ppm, metresU: mu, metresV: mv, done: 0,
      R: new Float32Array(N), G: new Float32Array(N), B: new Float32Array(N), A: new Float32Array(N), F: new Float32Array(N * 4),
      lastU: new Float32Array(16), lastV: new Float32Array(16), lastOk: new Uint8Array(16),
      paint: new Uint8Array(N * 4), fin: new Uint8Array(N * 4),
    };
  }

  function rasterStep(st, from, to) {
    const w = st.wall, W = st.W, H = st.H, N = st.N, ppm = st.ppm, mu = st.metresU, mv = st.metresV;
    const R = st.R, G = st.G, B = st.B, A = st.A, F = st.F, lastU = st.lastU, lastV = st.lastV, lastOk = st.lastOk;
    const dx = 0, dy = -1;
    to = Math.min(to, w.count);
    for (let i = from; i < to; i++) {
      const a = w.a[i], b = w.b[i], c = w.c[i];
      const kind = (c >>> 24) & 3;
      if (kind >= 2) continue;
      const inkA = ((b >>> 24) & 0xff) / 255;
      if ((c >>> 30) & 1) {   // v3 EXT sample, type in the nozzle field. 0 = fill behind: ink under everything already there
        if (((c >>> 16) & 7) === 0 && inkA > 0.0001) {
          const fr = (b & 0xff) / 255, fg = ((b >>> 8) & 0xff) / 255, fb = ((b >>> 16) & 0xff) / 255;
          for (let j = 0; j < N; j++) {
            const fa = (1 - A[j]) * inkA, na = A[j] + fa, inv = 1 / Math.max(na, 1e-5);
            R[j] = (R[j] * A[j] + fr * fa) * inv; G[j] = (G[j] * A[j] + fg * fa) * inv; B[j] = (B[j] * A[j] + fb * fa) * inv; A[j] = na;
          }
        }
        continue;   // unknown EXT types: drawn nowhere
      }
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
    st.done = Math.max(st.done, to);
  }

  // 8-bit paint + finish textures; glow (neon halo) only when asked (it is the slow part).
  function rasterPack(st, withGlow) {
    const N = st.N, W = st.W, H = st.H, R = st.R, G = st.G, B = st.B, A = st.A, F = st.F, paint = st.paint, fin = st.fin;
    for (let j = 0; j < N; j++) {
      paint[j * 4] = R[j] * 255 + 0.5; paint[j * 4 + 1] = G[j] * 255 + 0.5; paint[j * 4 + 2] = B[j] * 255 + 0.5;
      paint[j * 4 + 3] = clamp(A[j], 0, 1) * 255 + 0.5;
      for (let q = 0; q < 4; q++) fin[j * 4 + q] = clamp(F[j * 4 + q], 0, 1) * 255 + 0.5;
    }
    const gw = Math.max(1, W >> 2), gh = Math.max(1, H >> 2);
    const out = { W, H, paint, fin, gw, gh, ppm: st.ppm, metresU: st.metresU, metresV: st.metresV, glow: null };
    if (!withGlow) return out;
    // Neon halo: the neon paint blurred at quarter size (two box passes), added in the shader as glow.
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
    out.glow = glow8;
    return out;
  }

  // Whole wall at once (unchanged result).
  function raster(w, maxEdge) {
    const st = rasterBegin(w, maxEdge);
    rasterStep(st, 0, w.count);
    return rasterPack(st, true);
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
uniform sampler2D uPaint,uFin,uGlow,uSurf;uniform float uUseSurf,uBlend,uSurfMean;uniform vec2 uSurfTx;
uniform vec3 uView;uniform float uTime,uPulse,uFlake;uniform vec2 uMetres;
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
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
 if(uUseSurf>.5) wall=texture2D(uSurf,tuv).rgb;
 vec3 pc=paint.rgb;
 if(uBlend>0.){
  // paint sits IN the surface: takes its light/dark, thins out in cracks and pores, grainy spray edges
  float mean=uUseSurf>.5?uSurfMean:.16,lw=lum(wall),lb=lw;
  if(uUseSurf>.5){vec2 o=uSurfTx*3.;
   lb=(lum(texture2D(uSurf,tuv+vec2(o.x,0.)).rgb)+lum(texture2D(uSurf,tuv-vec2(o.x,0.)).rgb)+lum(texture2D(uSurf,tuv+vec2(0.,o.y)).rgb)+lum(texture2D(uSurf,tuv-vec2(0.,o.y)).rgb))*.25;}
  float shade=clamp(lw/max(mean,.02),.45,1.45);
  float cav=clamp((lb-lw)/max(mean,.02)*2.5,0.,1.);
  float grain=vnoise(uv*uMetres*260.);
  a*=1.-uBlend*cav*.55;
  a=clamp(a*mix(1.,.45+1.1*grain,uBlend*clamp((1.-a)*1.6,0.,1.)),0.,1.);
  pc*=mix(1.,mix(1.,shade,.65)*(1.-cav*.3),uBlend);
  pc+=(lw-lb)*.35*uBlend;}
 vec3 col=mix(wall,pc,a);vec3 emit=vec3(0.);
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

  function usesBrushes(w) {
    for (let i = 0; i < w.count; i++) { const c = w.c[i]; if (((c >>> 24) & 3) < 2 && !((c >>> 30) & 1) && ((c >>> 16) & 7) >= 5) return true; }
    return false;
  }
  function ready(wall) { return usesBrushes(wall) && !brushAtlas ? loadBrushes() : Promise.resolve(); }
  function edgeFor(opts) { const small = Math.min(window.innerWidth, window.innerHeight) < 700; return opts.maxEdge || (small ? 1400 : 2400); }

  // Draws art (parsed art.json) into canvas and animates it. Returns a stop() function (a Promise of it when the
  // piece uses texture brushes and the brush atlas still has to be decoded).
  function show(canvas, art, opts) {
    const wall = decode(b64(art.data));
    if (usesBrushes(wall) && !brushAtlas) return loadBrushes().then(() => showWall(canvas, wall, opts));
    return showWall(canvas, wall, opts);
  }
  function showWall(canvas, wall, opts) {
    opts = opts || {};
    const r = raster(wall, edgeFor(opts));
    const stage = mount(canvas, r, opts);
    return stage.stop;
  }

  // WebGL stage for one raster size. update(r) re-uploads the textures (timelapse frames).
  function mount(canvas, r, opts) {
    opts = opts || {};
    canvas.width = r.W; canvas.height = r.H;
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) {
      fallback2d(canvas, r);
      return { stop: () => {}, update: (nr) => fallback2d(canvas, nr), setSurface: () => {}, setBlend: () => {}, draw: () => {} };
    }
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
    const blackGlow = new Uint8Array(r.gw * r.gh * 4);
    const tPaint = texture(gl, 0, r.W, r.H, r.paint, true), tFin = texture(gl, 1, r.W, r.H, r.fin, false), tGlow = texture(gl, 2, r.gw, r.gh, r.glow || blackGlow, true);
    gl.uniform1i(gl.getUniformLocation(prog, "uPaint"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "uFin"), 1);
    gl.uniform1i(gl.getUniformLocation(prog, "uGlow"), 2);
    // optional wall surface (opts.surface: image/canvas at the wall's aspect) instead of the built-in concrete
    gl.uniform1i(gl.getUniformLocation(prog, "uSurf"), 3);
    const uUseSurf = gl.getUniformLocation(prog, "uUseSurf");
    gl.uniform1f(uUseSurf, 0);
    // opts.blend 0..1: paint picks up the wall texture (off by default: the gallery look stays as it was)
    const uBlend = gl.getUniformLocation(prog, "uBlend");
    function setBlend(v) { gl.useProgram(prog); gl.uniform1f(uBlend, clamp(+v || 0, 0, 1)); }
    setBlend(opts.blend);
    let tSurf = null;
    function setSurface(img) {
      gl.activeTexture(gl.TEXTURE3);
      if (!tSurf) tSurf = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tSurf);
      if (img) {
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.uniform1f(uUseSurf, img ? 1 : 0);
      if (img) {   // average brightness + texel size, for the blend
        const iw = img.width || img.naturalWidth || 1, ih = img.height || img.naturalHeight || 1;
        const c = document.createElement("canvas"); c.width = c.height = 16;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data; let m = 0;
        for (let i = 0; i < d.length; i += 4) m += (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) / 255;
        gl.uniform1f(gl.getUniformLocation(prog, "uSurfMean"), m / 256);
        gl.uniform2f(gl.getUniformLocation(prog, "uSurfTx"), 1 / iw, 1 / ih);
      }
    }
    if (opts.surface) setSurface(opts.surface);
    gl.uniform2f(gl.getUniformLocation(prog, "uMetres"), r.metresU, r.metresV);
    // flakes across an 8 m wall: the world uses 1400 (seen up close); on a web page about 1 flake per 5 screen px
    gl.uniform1f(gl.getUniformLocation(prog, "uFlake"), Math.max(250, Math.min(1400, (canvas.clientWidth || 1200) / 5 * 8 / r.metresU)));
    const uView = gl.getUniformLocation(prog, "uView"), uTime = gl.getUniformLocation(prog, "uTime"), uPulse = gl.getUniformLocation(prog, "uPulse");
    gl.viewport(0, 0, r.W, r.H);
    function upload(unit, tex, w, h, data) {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
    function update(nr) {
      upload(0, tPaint, nr.W, nr.H, nr.paint); upload(1, tFin, nr.W, nr.H, nr.fin);
      upload(2, tGlow, nr.gw, nr.gh, nr.glow || blackGlow);
    }

    // view: pointer position over the canvas tilts it; otherwise a slow sway keeps the finishes moving
    let tx = 0, ty = 0, lastInput = -1e9, run = true;
    const still = !opts.manual && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function point(cx, cy) {
      const b = canvas.getBoundingClientRect();
      tx = clamp(((cx - b.left) / b.width) * 2 - 1, -1.2, 1.2); ty = clamp(((cy - b.top) / b.height) * 2 - 1, -1.2, 1.2);
      lastInput = performance.now();
    }
    canvas.addEventListener("pointermove", (e) => point(e.clientX, e.clientY));
    canvas.addEventListener("touchmove", (e) => { if (e.touches[0]) point(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
    let vx = 0, vy = 0;
    const bpm = opts.bpm || 124;
    // draw(t): one frame at time t (seconds). opts.manual: no animation loop, the caller draws each frame
    // (frame-exact video export); otherwise requestAnimationFrame drives it.
    function draw(t) {
      const now = t * 1000;
      const idle = opts.manual || now - lastInput > 2500;
      const gx = idle ? Math.sin(t * 0.37) * 0.7 : tx, gy = idle ? Math.sin(t * 0.23 + 1) * 0.45 : ty;
      vx += (gx - vx) * 0.08; vy += (gy - vy) * 0.08;
      gl.uniform3f(uView, vx * 0.55, -vy * 0.45, 1);
      gl.uniform1f(uTime, still ? 0 : t);
      const beat = (t * bpm / 60) % 1;
      gl.uniform1f(uPulse, opts.pulse ? opts.pulse(t) : still ? 0.3 : Math.exp(-beat * 5));   // opts.pulse: outside beat (e.g. a song)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    function frame(now) { if (!run) return; draw(now / 1000); requestAnimationFrame(frame); }
    if (!opts.manual) requestAnimationFrame(frame);
    return { stop: () => { run = false; }, update, setSurface, setBlend, draw };
  }

  // ------------------------------------------------------------------ timelapse
  // Replays the strokes in painted order (samples carry no time, so the pace is even per sample). Costs nothing to
  // store: it is the same art.json. Seeking back redraws from the start in chunks.
  // Returns a Promise of { play(), pause(), toggle(), seek(0..1), setSpeed(x), playing(), progress(), stop() }.
  // opts.onProgress(fraction, playing) is called on every change. opts.seconds = length at 1x (default from size).
  function player(canvas, art, opts) {
    opts = opts || {};
    const wall = decode(b64(art.data));
    return ready(wall).then(() => {
      const st = rasterBegin(wall, edgeFor(opts));
      const total = Math.max(1, wall.count);
      const base = opts.seconds || clamp(total / 350, 8, 45);
      const stage = mount(canvas, rasterPack(st, false), opts);
      let pos = 0, target = 0, speed = 1, playing = false, alive = true, last = 0, finalShown = false;
      const notify = () => { if (opts.onProgress) opts.onProgress(pos / total, playing); };
      function drawTo(n) {
        n = clamp(Math.round(n), 0, total);
        if (n < st.done) {   // back in time: start over
          st.R.fill(0); st.G.fill(0); st.B.fill(0); st.A.fill(0); st.F.fill(0); st.lastOk.fill(0); st.done = 0;
        }
        if (n > st.done) rasterStep(st, st.done, n);
        pos = n;
        const end = n >= total;
        stage.update(rasterPack(st, end));   // neon glow only on the finished wall
        finalShown = end;
      }
      function tick(now) {
        if (!alive) return;
        if (playing) {
          const dt = last ? Math.min(0.5, (now - last) / 1000) : 0;
          target = Math.min(total, target + dt * speed * total / base);
          if (Math.round(target) !== pos) drawTo(target);
          if (pos >= total) playing = false;
          notify();
        }
        last = now;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      const api = {
        play() { if (pos >= total) { target = 0; drawTo(0); } playing = true; last = 0; notify(); },
        pause() { playing = false; notify(); },
        toggle() { if (playing) api.pause(); else api.play(); },
        seek(f) { target = clamp(f, 0, 1) * total; drawTo(target); notify(); },
        setSpeed(x) { speed = Math.max(0.1, x); },
        playing: () => playing,
        progress: () => pos / total,
        seconds: () => base,
        setSurface: (img) => stage.setSurface(img),
        setBlend: (v) => stage.setBlend(v),
        draw: (t) => stage.draw(t),
        stop() { alive = false; stage.stop(); },
      };
      if (opts.start === "end") { drawTo(total); target = total; } else { drawTo(0); }
      if (opts.autoplay) api.play();
      notify();
      return api;
    });
  }

  window.NtaGraffitiViewer = { show, player, decode, raster, rasterBegin, rasterStep, rasterPack, loadBrushes };
})();
