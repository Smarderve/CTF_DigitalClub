import { DIGITAL_CLUB_LOGO_HEIGHT, DIGITAL_CLUB_LOGO_WIDTH } from "../brand";

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;

void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 v_uv;
uniform float u_time;
uniform vec2 u_res;
uniform sampler2D u_logo;
uniform float u_logoAspect;
uniform float u_logoReady;

float saturate(float value) {
  return clamp(value, 0.0, 1.0);
}

float ease(float value) {
  return value * value * (3.0 - 2.0 * value);
}

float waveField(vec2 p, float t) {
  return sin(p.x * 3.4 + t * 0.85 + 1.35 * sin(p.y * 2.7 - t * 0.55))
       + 0.55 * sin(p.x * 6.1 - p.y * 1.9 - t * 1.15)
       + 0.30 * sin(p.x * 2.2 + p.y * 4.8 + t * 0.6);
}

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  return 0.62 * vnoise(p) + 0.38 * vnoise(p * 2.07 + vec2(5.3, 1.7));
}

void main() {
  float T = u_time;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = v_uv;
  float xw = uv.x * aspect;

  // 0-1.2s: the liquid pours in from the top. 1.0-2.2s: it closes the last gaps.
  float coverRaw = saturate((T + 0.12) / 2.30);
  float cover = coverRaw * (1.58 - 0.58 * coverRaw);
  float waveFront = 0.042 * sin(xw * 3.6 + T * 1.05)
                  + 0.022 * sin(xw * 8.4 - T * 1.65 + 1.3)
                  + 0.030 * sin(xw * 1.9 + T * 0.55 + 0.4);
  float pourStrength = 1.0 - smoothstep(0.75, 1.9, T);
  float streamPhase = T * 0.9;
  float tongueA = exp(-pow((uv.x - (0.50 + 0.045 * sin(streamPhase))) / 0.115, 2.0));
  float tongueB = exp(-pow((uv.x - (0.27 + 0.030 * sin(streamPhase * 0.8 + 1.2))) / 0.055, 2.0));
  float tongueC = exp(-pow((uv.x - (0.76 + 0.025 * sin(streamPhase * 0.7 + 2.4))) / 0.050, 2.0));
  float frontY = mix(1.02, -0.20, cover) + waveFront;
  frontY -= pourStrength * (0.15 * tongueA + 0.075 * tongueB + 0.065 * tongueC);
  frontY += 0.018 * sin(xw * 15.0 - T * 2.1) * pourStrength;

  float liquid = smoothstep(frontY - 0.006, frontY + 0.006, uv.y);
  float dFront = uv.y - frontY;

  // The surface behind the pour is deep emerald, never black.
  vec3 air = mix(vec3(0.022, 0.140, 0.104), vec3(0.036, 0.215, 0.158), smoothstep(0.0, 1.0, uv.y));
  float airGlow = exp(-pow((uv.x - 0.5) * 1.65, 2.0) - pow((uv.y - 0.88) * 1.35, 2.0));
  air += vec3(0.032, 0.165, 0.112) * airGlow * (0.40 + 0.45 * pourStrength);
  air += vec3(0.045, 0.230, 0.165) * 0.34 * exp(-pow((uv.x - 0.5 - 0.06 * sin(T * 1.1)) / 0.115, 2.0)) * smoothstep(0.0, 0.35, uv.y) * pourStrength;
  air *= 0.93 + 0.07 * sin(xw * 4.0 + uv.y * 6.5 + T * 0.8);

  vec2 p = vec2(xw, uv.y);
  vec2 flow = p;
  flow.x += 0.13 * sin(p.y * 3.1 + T * 0.85 + sin(p.x * 1.6 + T * 0.35));
  flow.y += 0.10 * sin(p.x * 3.4 - T * 0.75 + cos(p.y * 2.1 - T * 0.28));

  float bigWave = waveField(flow, T);
  vec2 noisePoint = vec2(
    flow.x * 1.25 + 0.32 * sin(flow.y * 1.7 + T * 0.45),
    flow.y * 1.55 - 0.28 * cos(flow.x * 1.9 - T * 0.35)
  );
  float n = fbm(noisePoint + vec2(T * 0.10, -T * 0.08));
  float detail = vnoise(noisePoint * 6.3 + vec2(T * 0.34, -T * 0.26));
  float swirl = 0.5 + 0.5 * sin(n * 9.0 + flow.x * 1.7 + flow.y * 1.1 + T * 0.62);
  float folds = 0.5 + 0.5 * sin(n * 21.0 + flow.x * 2.0 - flow.y * 1.5 - T * 0.72 + bigWave * 0.55);

  vec3 deep = vec3(0.004, 0.040, 0.031);
  vec3 emerald = vec3(0.009, 0.150, 0.108);
  vec3 club = vec3(0.024, 0.675, 0.416);
  vec3 blue = vec3(0.075, 0.663, 0.890);
  vec3 mint = vec3(0.52, 0.98, 0.80);

  vec3 col = mix(deep, emerald, 0.30 + 0.58 * n);
  float body = exp(-pow((flow.x - aspect * 0.50 - 0.10 * sin(T * 0.5)) / (aspect * 0.56), 2.0)
                 - pow((flow.y - 0.54 - 0.08 * sin(T * 0.6 + 0.8)) / 0.48, 2.0));
  col = mix(col, club, clamp(0.13 + 0.43 * body * (0.55 + 0.45 * n), 0.0, 0.61));
  col *= 0.80 + 0.18 * smoothstep(0.0, 0.9, uv.y + 0.12 * sin(flow.x * 2.0 + T * 0.4));
  col *= 0.84 + 0.16 * smoothstep(-0.8, 0.8, sin(flow.x * 3.1 - flow.y * 4.4 - T * 0.72 + bigWave * 0.55));
  col *= 0.92 + 0.16 * detail;

  float blueSide = smoothstep(0.58, 1.0, uv.x) * (0.40 + 0.35 * sin(n * 7.0 + flow.y * 2.2 - T * 0.55));
  col += blue * 0.060 * clamp(blueSide, 0.0, 1.0) * (0.65 + 0.35 * swirl);

  float ribbonA = pow(clamp(0.5 + 0.5 * sin(flow.x * 4.2 + flow.y * 2.6 - T * 1.05 + 1.1 * sin(flow.y * 2.3 + T * 0.4)), 0.0, 1.0), 5.0);
  float ribbonB = pow(clamp(0.5 + 0.5 * sin(flow.x * 2.4 - flow.y * 5.2 + T * 0.9 + 0.8 * sin(flow.x * 3.0 - T * 0.45)), 0.0, 1.0), 9.0);
  col += mix(club, mint, 0.68) * (ribbonA * 0.19 + ribbonB * 0.11);

  float glint = pow(clamp(0.5 + 0.5 * sin(flow.x * 7.2 - flow.y * 4.6 - T * 1.45 + 0.9 * sin(flow.y * 2.6 + T * 0.5)), 0.0, 1.0), 20.0);
  col += vec3(0.88, 1.0, 0.95) * glint * 0.20;

  float bubbles = smoothstep(0.80, 0.96, detail) * (0.5 + 0.5 * sin(detail * 28.0 + n * 9.0 + T * 0.7));
  col += vec3(0.36, 0.82, 0.64) * bubbles * 0.10;

  // Bright surface-tension rim along the falling front, then a dense shadow below it.
  float rim = smoothstep(0.085, 0.012, dFront) * smoothstep(0.0, 0.012, dFront);
  col += mix(club, mint, 0.55) * rim * 0.38;
  col += vec3(0.9, 1.0, 0.96) * pow(rim, 3.0) * 0.22;
  col *= 1.0 - 0.20 * smoothstep(0.14, 0.025, dFront) * (1.0 - smoothstep(0.025, 0.0, dFront));

  // 2.0-3.4s: the official logo emerges through the liquid surface.
  if (T > 1.95) {
    float revealLinear = saturate((T - 2.0) / 1.4);
    float reveal = 1.0 - pow(1.0 - revealLinear, 2.2);
    float logoLift = smoothstep(3.2, 4.8, T);
    float logoWidthUv = min(0.50, 0.66 / max(aspect, 0.1));
    float logoHeightUv = (logoWidthUv * aspect) / max(u_logoAspect, 0.1);
    vec2 logoCenter = vec2(0.5, 0.52 - 0.022 * (1.0 - reveal) + 0.040 * logoLift);
    vec2 lp = (uv - logoCenter) / vec2(logoWidthUv, logoHeightUv) + 0.5;
    vec2 lq = lp - 0.5;
    float inLogo = float(lp.x >= 0.0 && lp.x <= 1.0 && lp.y >= 0.0 && lp.y <= 1.0);
    float ld = length(lq);
    float liquidMaskWave = 0.13 * sin(lq.x * 6.5 - T * 2.2 + lq.y * 2.0)
                         + 0.07 * sin(lq.y * 9.5 + T * 1.7);
    float logoMask = smoothstep(0.0, 0.14, reveal * 1.42 - ld * 1.36 + liquidMaskWave * reveal);
    float distortStrength = mix(0.032, 0.0024, reveal) + 0.0016 * sin(T * 1.3);
    float halo = exp(-ld * ld * 5.5) * reveal;
    col *= 1.0 - 0.26 * exp(-ld * ld * 1.2) * reveal;
    col += mix(club, mint, 0.42) * halo * 0.16;
    vec2 ripple = vec2(
      0.72 * sin(lp.y * 9.0 + lp.x * 2.5 + T * 2.3) + 0.28 * sin(lp.y * 17.0 - T * 3.1),
      0.72 * cos(lp.x * 8.0 - lp.y * 1.5 - T * 2.0) + 0.28 * cos(lp.x * 15.0 + T * 2.7)
    );
    vec2 sampleUv = lp + ripple * distortStrength;
    vec4 logo = texture2D(u_logo, clamp(sampleUv, 0.0, 1.0));
    float logoAlpha = logo.a * logoMask * inLogo * u_logoReady;

    float sweepPos = mix(-0.35, 1.35, 0.5 + 0.5 * sin(T * 0.7 - 0.6));
    float sweep = exp(-pow((lp.x * 0.72 + lp.y * 0.42 - sweepPos) * 3.4, 2.0));
    vec3 logoRgb = logo.rgb
                 + vec3(0.85, 1.0, 0.93) * sweep * 0.16
                 + mix(club, mint, 0.5) * (ribbonA * 0.5 + ribbonB * 0.5) * 0.06;
    col = mix(col, logoRgb, logoAlpha);

    float glassEdge = smoothstep(0.085, 0.015, ld) * smoothstep(0.0, 0.03, ld)
                    * (0.25 + 0.75 * smoothstep(-0.2, 0.5, lq.y)) * reveal;
    col += mint * glassEdge * 0.08 * (1.0 - logoAlpha * 0.5);
  }

  col = mix(air, col, liquid);
  vec2 vignette = uv - 0.5;
  col *= 1.0 - 0.22 * dot(vignette, vignette);
  col += (hash21(gl_FragCoord.xy + fract(T) * 31.0) - 0.5) * 0.018;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export type LiquidRevealRenderer = {
  dispose: () => void;
};

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function createLiquidRevealRenderer(
  canvas: HTMLCanvasElement,
  options: { logoSrc: string; durationMs: number; timeScale?: number; onFailure?: () => void },
): LiquidRevealRenderer | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    const attributes: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    };
    gl =
      (canvas.getContext("webgl", attributes) as WebGLRenderingContext | null) ??
      (canvas.getContext("experimental-webgl" as "webgl", attributes) as WebGLRenderingContext | null);
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const context = gl;
  const vertexShader = compileShader(context, context.VERTEX_SHADER, VERTEX_SHADER);
  const fragmentShader = compileShader(context, context.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vertexShader || !fragmentShader) {
    if (vertexShader) context.deleteShader(vertexShader);
    if (fragmentShader) context.deleteShader(fragmentShader);
    return null;
  }

  const program = context.createProgram();
  if (!program) {
    context.deleteShader(vertexShader);
    context.deleteShader(fragmentShader);
    return null;
  }
  context.attachShader(program, vertexShader);
  context.attachShader(program, fragmentShader);
  context.linkProgram(program);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    context.deleteProgram(program);
    context.deleteShader(vertexShader);
    context.deleteShader(fragmentShader);
    return null;
  }

  const buffer = context.createBuffer();
  const texture = context.createTexture();
  const aPos = context.getAttribLocation(program, "a_pos");
  const uTime = context.getUniformLocation(program, "u_time");
  const uRes = context.getUniformLocation(program, "u_res");
  const uLogo = context.getUniformLocation(program, "u_logo");
  const uLogoAspect = context.getUniformLocation(program, "u_logoAspect");
  const uLogoReady = context.getUniformLocation(program, "u_logoReady");

  if (!buffer || !texture || aPos < 0 || !uTime || !uRes || !uLogo || !uLogoAspect || !uLogoReady) {
    context.deleteBuffer(buffer);
    context.deleteTexture(texture);
    context.deleteProgram(program);
    context.deleteShader(vertexShader);
    context.deleteShader(fragmentShader);
    return null;
  }

  context.useProgram(program);
  context.bindBuffer(context.ARRAY_BUFFER, buffer);
  context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), context.STATIC_DRAW);
  context.enableVertexAttribArray(aPos);
  context.vertexAttribPointer(aPos, 2, context.FLOAT, false, 0, 0);

  context.activeTexture(context.TEXTURE0);
  context.bindTexture(context.TEXTURE_2D, texture);
  context.texImage2D(
    context.TEXTURE_2D,
    0,
    context.RGBA,
    1,
    1,
    0,
    context.RGBA,
    context.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 0]),
  );
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
  context.uniform1i(uLogo, 0);
  context.uniform1f(uLogoAspect, DIGITAL_CLUB_LOGO_WIDTH / DIGITAL_CLUB_LOGO_HEIGHT);
  context.uniform1f(uLogoReady, 0);
  context.disable(context.DEPTH_TEST);
  context.disable(context.BLEND);

  let disposed = false;
  let frame = 0;
  let observer: ResizeObserver | null = null;

  const image = new Image();
  image.decoding = "async";

  const cleanup = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    window.removeEventListener("resize", resize);
    canvas.removeEventListener("webglcontextlost", handleContextLost);
    image.onload = null;
    image.onerror = null;
    cancelAnimationFrame(frame);
    try {
      context.deleteBuffer(buffer);
      context.deleteTexture(texture);
      context.deleteProgram(program);
      context.deleteShader(vertexShader);
      context.deleteShader(fragmentShader);
      context.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      // The context may already be gone.
    }
  };

  function handleContextLost(event: Event) {
    event.preventDefault();
    if (disposed) return;
    disposed = true;
    cleanup();
    options.onFailure?.();
  }

  function resize() {
    if (disposed || context.isContextLost()) return;
    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, rect.width || window.innerWidth || 1280);
    const cssHeight = Math.max(1, rect.height || window.innerHeight || 720);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let width = cssWidth * dpr;
    let height = cssHeight * dpr;
    const maxPixels = 1_350_000;
    const scale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, width * height)));
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.viewport(0, 0, width, height);
    context.uniform2f(uRes, width, height);
  }

  canvas.addEventListener("webglcontextlost", handleContextLost, false);
  window.addEventListener("resize", resize);
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(resize);
    observer.observe(canvas);
  }

  image.onload = () => {
    if (disposed || context.isContextLost()) return;
    try {
      context.useProgram(program);
      context.activeTexture(context.TEXTURE0);
      context.bindTexture(context.TEXTURE_2D, texture);
      context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, 1);
      context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, context.RGBA, context.UNSIGNED_BYTE, image);
      context.uniform1i(uLogo, 0);
      context.uniform1f(uLogoAspect, image.naturalWidth / Math.max(1, image.naturalHeight));
      context.uniform1f(uLogoReady, 1);
    } catch {
      // Keep the liquid animation running if the logo upload fails.
    }
  };
  image.src = options.logoSrc;

  context.useProgram(program);
  resize();

  const startedAt = performance.now();
  const draw = (now: number) => {
    if (disposed || context.isContextLost()) return;
    const elapsedMs = Math.min(options.durationMs, Math.max(0, now - startedAt));
    context.useProgram(program);
    context.uniform1f(uTime, (elapsedMs / 1000) * (options.timeScale ?? 1));
    context.drawArrays(context.TRIANGLES, 0, 3);
    if (elapsedMs < options.durationMs) {
      frame = requestAnimationFrame(draw);
    }
  };
  frame = requestAnimationFrame(draw);

  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      cleanup();
    },
  };
}
