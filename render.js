// Draws the house. Metres; x east, y north, z up, floor at 0. The light is computed beforehand (web/bake_light.py), so a phone only has to draw it.
'use strict';
function makeRenderer(canvas, touch) {
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
if (!gl) return null;

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in uint aFlags; layout(location=2) in vec4 aNormal; layout(location=3) in vec2 aUv; layout(location=4) in vec4 aColor; layout(location=5) in vec4 aLight; layout(location=6) in vec2 aLightUv;
uniform mat4 uView; uniform vec3 uLo, uSize; uniform float uUv;
out vec3 vPos, vNormal; out vec2 vUv, vLightUv; out vec4 vColor; out vec3 vLight; out float vRough; flat out uint vFlags;
void main() { vPos = uLo + aPos * uSize; vNormal = aNormal.xyz; vRough = aNormal.w; vUv = aUv * uUv; vColor = aColor; vLight = aLight.rgb; vLightUv = aLightUv; vFlags = aFlags; gl_Position = uView * vec4(vPos, 1.); }`;
const FS = `#version 300 es
precision highp float; precision highp int; precision mediump sampler2DArray;
uniform sampler2DArray uT0, uT1, uT2, uT3; uniform sampler2D uLm; uniform samplerCube uEnv;
uniform vec3 uRange, uEye, uGain, uEnvGain, uBoxLo, uBoxHi, uEnvAt; uniform float uHasEnv, uEnvLod; uniform bool uRaw; uniform vec2 uAdapt;
in vec3 vPos, vNormal; in vec2 vUv, vLightUv; in vec4 vColor; in vec3 vLight; in float vRough; flat in uint vFlags; out vec4 oColor;
// Unreal's film curve with the numbers of the game (slope 1.45, toe .12, shoulder .47, white clip .01)
vec3 film(vec3 c) {
  const mat3 IN = mat3(.61309732, .07019422, .02061560, .33952285, .91635557, .10956983, .04737927, .01345259, .86981512), BACK = mat3(1.70505154, -.13025714, -.02400328, -.62179068, 1.14080289, -.12896877, -.08325840, -.01054853, 1.15297171);
  const vec3 Y = vec3(.27222872, .67408177, .05368952); const float S = 1.45, T = .12, H = .47, W = .01, TS = 1. - T, HS = 1. + W - H;
  c = max(IN * c, 0.); c = max(mix(vec3(dot(c, Y)), c, .96), 1e-6);
  float bt = .18 / TS - 1., tm = log(.18) / 2.302585 - .5 * log((1. + bt) / (1. - bt)) * (TS / S), sm = (1. - T) / S - tm, hm = H / S - sm;
  vec3 l = log(c) / 2.302585, st = S * (l + sm), toe = 2. * TS / (1. + exp(-2. * S / TS * (l - tm))), sh = 1. + W - 2. * HS / (1. + exp(2. * S / HS * (l - hm)));
  toe = mix(st, toe, vec3(lessThan(l, vec3(tm)))); sh = mix(st, sh, vec3(greaterThan(l, vec3(hm))));
  vec3 t = clamp((l - tm) / (hm - tm), 0., 1.); t = hm < tm ? 1. - t : t; t = (3. - 2. * t) * t * t; c = mix(toe, sh, t);
  c = max(mix(vec3(dot(c, Y)), c, .93), 0.); return clamp(BACK * c, 0., 1.);
}
// The surroundings are kept with the white balance of their own room; dividing by it gives plain light again.
vec3 env(vec3 r, float lod) { vec3 e = textureLod(uEnv, vec3(r.x, r.z, r.y), lod).rgb; return e * e * 10. / uEnvGain; }
void main() {
  uint kind = vFlags >> 14, layer = vFlags & 1023u, size = (vFlags >> 10) & 3u; bool metal = (vFlags & 8192u) != 0u;
  vec4 tex = vec4(1.); vec2 dx = dFdx(vUv), dy = dFdy(vUv);
  if ((vFlags & 4096u) != 0u) { vec3 at = vec3(vUv, float(layer)); tex = size == 0u ? textureGrad(uT0, at, dx, dy) : size == 1u ? textureGrad(uT1, at, dx, dy) : size == 2u ? textureGrad(uT2, at, dx, dy) : textureGrad(uT3, at, dx, dy); }
  if (tex.a < .45) discard;
  vec3 base = vColor.rgb * vColor.rgb * 1.5 * tex.rgb, to = normalize(vPos - uEye), n = normalize(vNormal); if (dot(n, to) > 0.) n = -n;
  float rough = clamp(vRough, .02, 1.), nv = max(dot(n, -to), 0.), alpha = 1.;
  vec3 light = vec3(0.); if (kind == 0u) { vec3 s = texture(uLm, vLightUv).rgb; light = s * s * uRange; } else if (kind == 1u) light = vLight * vLight * uRange;
  vec3 r = reflect(to, n), shine = vec3(0.), around = vec3(.25, .12, .035);
  if (uHasEnv > 0.) {
    // the mirrored ray ends at the walls of the room, so reflections stay where they belong
    vec3 a = (uBoxHi - vPos) / r, b = (uBoxLo - vPos) / r, m = max(a, b); float d = max(min(min(m.x, m.y), m.z), 0.); vec3 q = vPos + r * d - uEnvAt;
    shine = env(q, uEnvLod * min(1., 1.9 * rough)); around = env(n, uEnvLod - .5); around = mix(around, dot(around * uGain, vec3(1. / 3.)) / uGain, .8);
  }
  float edge = pow(1. - nv, 5.) * (1. - rough); vec3 c;
  if (kind == 2u) c = vColor.a > .003 ? base * vColor.a * 16. : base * around;
  else if (kind == 3u) { float f = metal ? .24 + .7 * edge : .04 + .8 * edge; alpha = clamp(max(vColor.a, f), .04, 1.); c = base * around * (1. + 1.2 * smoothstep(.2, .32, rough)) + shine * f / alpha; }
  else if (metal) c = mix(base * light, base * shine, uHasEnv * (1. - .5 * rough));
  else { float seen = clamp(dot(light, uGain) * .8, 0., 1.); c = base * light + shine * (.05 + .8 * edge) * (1. - .55 * rough) * seen; }
  if (uRaw) { oColor = vec4(sqrt(clamp(c * uGain / 10., 0., 1.)), alpha); return; }
  // like an eye: places that are far brighter or darker than the room are pulled towards it. The light itself is smooth, so the pictures on it keep their contrast.
  float bright = dot(kind < 2u ? light : around, uGain) / 3.; c *= uGain * (bright > uAdapt.x ? pow(bright / uAdapt.x, -uAdapt.y) : 1.);
  c = film(c); c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; oColor = vec4(c, alpha);
}`;
const compile = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
const program = gl.createProgram(); gl.attachShader(program, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
gl.useProgram(program); const U = {}; for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(program, i).name; U[n] = gl.getUniformLocation(program, n); }
['uT0', 'uT1', 'uT2', 'uT3', 'uLm', 'uEnv'].forEach((n, i) => gl.uniform1i(U[n], i));
gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
gl.enable(gl.DEPTH_TEST); gl.clearColor(.012, .014, .02, 1);

// ---------------------------------------------------------------- pictures: one stack of layers per size, so a whole room is drawn in one go
const aniso = gl.getExtension('EXT_texture_filter_anisotropic'), PLAIN = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
async function sheet(size, unit, info, picture, step) {
  const t = gl.createTexture(), n = +size, g = 2048 / n, half = touch && n == 1024 ? 2 : 1, m = n / half;
  const bind = () => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); };
  bind(); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(m) + 1, gl.SRGB8_ALPHA8, m, m, Math.max(1, info.layers)); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, touch ? 4 : 8);
  for (let k = 0; k < info.files.length; k++) {
    const s = await picture(info.files[k]);
    for (let j = 0; j < g * g && k * g * g + j < info.layers; j++) { const part = await createImageBitmap(s, j % g * n, (j / g | 0) * n, n, n, half > 1 ? { ...PLAIN, resizeWidth: m, resizeHeight: m, resizeQuality: 'high' } : PLAIN); bind(); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k * g * g + j, m, m, 1, gl.RGBA, gl.UNSIGNED_BYTE, part); part.close(); }
    s.close(); step();
  }
  bind(); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
}

// ---------------------------------------------------------------- one room
function room(c, raw, lm) {
  const N = c.vertices, V = new Uint8Array(N * 24), V16 = new Uint16Array(V.buffer); let at = 0;
  const wide = (n, off) => { const len = N * n; for (let k = 0, i = at; k < n; k++) { let p = 0; for (let v = 0, o = off / 2 + k; v < N; v++, i++, o += 12) { p = p + raw[i] + raw[i + len] * 256 & 65535; V16[o] = p; } } at += len * 2; };
  const small = (n, off) => { for (let k = 0, i = at; k < n; k++) { let p = 0; for (let v = 0, o = off + k; v < N; v++, i++, o += 24) { p = p + raw[i] & 255; V[o] = p; } } at += N * n; };
  wide(3, 0); wide(1, 6); small(4, 8); wide(2, 12); small(4, 16); wide(2, 20);
  const M = c.indices, I = new Uint32Array(M); let top = 0; for (let i = 0; i < M; i++) { const v = top - (raw[at + i] + raw[at + i + M] * 256 + raw[at + i + 2 * M] * 65536 + raw[at + i + 3 * M] * 16777216); I[i] = v; if (v + 1 > top) top = v + 1; }
  const o = { ...c, light: c.light.map(l => l * (c.boost ?? 1)), size: c.hi.map((h, k) => h - c.lo[k]), vao: gl.createVertexArray(), lm: gl.createTexture() };
  gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, V, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW);
  for (let k = 0; k < 7; k++) gl.enableVertexAttribArray(k);
  gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 24, 0); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, 24, 6); gl.vertexAttribPointer(2, 4, gl.BYTE, true, 24, 8); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_SHORT, true, 24, 12); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 24, 16);
  // the same four bytes: light of a corner, or the place in the light picture
  gl.vertexAttribPointer(5, 4, gl.UNSIGNED_INT_2_10_10_10_REV, true, 24, 20); gl.vertexAttribPointer(6, 2, gl.UNSIGNED_SHORT, true, 24, 20); gl.bindVertexArray(null);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, o.lm); if (lm) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, lm); lm.close(); }
  for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
  return o;
}

// ---------------------------------------------------------------- a picture
const ADAPT = [1.1, .5], black = gl.createTexture(); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_CUBE_MAP, black); for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
function matrix({ r, u, f }, eye, tx, ty) { const n = .04, z = 60, d = a => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]), A = (z + n) / (z - n), C = -2 * z * n / (z - n), M = new Float32Array(16); for (let k = 0; k < 3; k++) { M[k * 4] = r[k] / tx; M[k * 4 + 1] = u[k] / ty; M[k * 4 + 2] = f[k] * A; M[k * 4 + 3] = f[k]; } M[12] = d(r) / tx; M[13] = d(u) / ty; M[14] = d(f) * A + C; M[15] = d(f); return M; }
function inView(M, c) { for (const [k, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [3, 0]]) { let out = true; for (let i = 0; i < 8 && out; i++) { const x = i & 1 ? c.hi[0] : c.lo[0], y = i & 2 ? c.hi[1] : c.lo[1], z = i & 4 ? c.hi[2] : c.lo[2]; if (M[3] * x + M[7] * y + M[11] * z + M[15] + s * (M[k] * x + M[4 + k] * y + M[8 + k] * z + M[12 + k]) > 0) out = false; } if (out) return false; } return true; }
/** list = rooms from far to near. raw = for reflections: plain light instead of the finished picture. */
function scene(M, eye, gain, list, raw) {
  let drawn = 0; gl.uniformMatrix4fv(U.uView, false, M); gl.uniform3fv(U.uEye, eye); gl.uniform1i(U.uRaw, raw ? 1 : 0); gl.uniform3fv(U.uGain, gain); gl.uniform2fv(U.uAdapt, ADAPT); list = list.filter(c => inView(M, c));
  const one = (c, start, n) => {
    if (!n) return; const e = raw ? null : c.env; gl.uniform3fv(U.uLo, c.lo); gl.uniform3fv(U.uSize, c.size); gl.uniform1f(U.uUv, c.uv); gl.uniform3fv(U.uRange, c.light); gl.uniform1f(U.uHasEnv, e ? 1 : 0); gl.uniform3fv(U.uBoxLo, c.box[0]); gl.uniform3fv(U.uBoxHi, c.box[1]); if (e) { gl.uniform3fv(U.uEnvAt, e.at); gl.uniform1f(U.uEnvLod, e.lod); gl.uniform3fv(U.uEnvGain, e.gain); }
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, c.lm); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_CUBE_MAP, e ? e.tex : black); gl.bindVertexArray(c.vao); gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, start * 4); drawn += n / 3;
  };
  gl.disable(gl.BLEND); gl.depthMask(true); for (let i = list.length; i--;) one(list[i], 0, list[i].indices - list[i].glass);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); for (const c of list) one(c, c.indices - c.glass, c.glass); gl.depthMask(true); gl.disable(gl.BLEND); return drawn;
}
// What shiny things of a room mirror: the room seen from its middle, all around. It is made here, so nothing has to be downloaded for it.
// Cube space is (east, up, north). Rows of a face run downwards, so each picture is drawn upside down.
const FACES = [[[1, 0, 0], [0, -1, 0], [0, 0, -1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, -1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [-1, 0, 0], [0, 0, -1]]], frame = gl.createFramebuffer(), depth = {};
function reflect(c, at, gain, list, n) {
  const t = c.env?.tex ?? gl.createTexture(); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_CUBE_MAP, t); if (!c.env) { gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(n) + 1, gl.RGBA8, n, n); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  if (!depth[n]) { depth[n] = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth[n]); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, n, n); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth[n]); gl.viewport(0, 0, n, n);
  FACES.forEach(([f, r, u], k) => { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + k, t, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); scene(matrix({ f, r, u }, at, 1, 1), at, gain, list, true); });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_CUBE_MAP, t); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); c.env = { tex: t, at, gain, lod: Math.log2(n) - 1 };
}
const view = (w, h, B, eye, t, gain, list) => { gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); return scene(matrix(B, eye, t * w / h, t), eye, gain, list, false); };
return { ADAPT, sheet, room, reflect, view, PLAIN };
}
