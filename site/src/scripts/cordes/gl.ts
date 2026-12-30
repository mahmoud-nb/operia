// Dessin des cordes : un seul appel WebGL2 par image. Chaque segment est une instance
// (un rectangle fin aux bords adoucis) reliant deux points consécutifs du même tampon.

const VERTEX = `#version 300 es
layout(location=0) in vec4 a; // x, y, opacité, teinte
layout(location=1) in vec4 b;
uniform vec2 uSize;
uniform float uWidth;
uniform int uSamples;
out float vSide;
out float vAlpha;
out float vTone;
void main() {
  bool last = gl_InstanceID % uSamples == uSamples - 1; // pas de segment entre deux cordes
  float end = float(gl_VertexID / 2);
  float side = float(gl_VertexID % 2) * 2.0 - 1.0;
  vec2 dir = b.xy - a.xy;
  float len = max(length(dir), 0.001);
  vec2 normal = vec2(-dir.y, dir.x) / len;
  float reach = uWidth * 0.5 + 0.75;
  vec2 p = mix(a.xy, b.xy, end) + normal * side * reach;
  vec2 clip = p / uSize * 2.0 - 1.0;
  gl_Position = last ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(clip.x, -clip.y, 0.0, 1.0);
  vSide = side * reach;
  vAlpha = mix(a.z, b.z, end);
  vTone = mix(a.w, b.w, end);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in float vSide;
in float vAlpha;
in float vTone;
uniform float uWidth;
uniform float uGain;
uniform vec3 uColors[4];
out vec4 color;
void main() {
  float edge = clamp(uWidth * 0.5 + 0.5 - abs(vSide), 0.0, 1.0);
  float t = clamp(vTone, 0.0, 3.0);
  vec3 c = t < 1.0 ? mix(uColors[0], uColors[1], t)
         : t < 2.0 ? mix(uColors[1], uColors[2], t - 1.0)
         : mix(uColors[2], uColors[3], t - 2.0);
  float alpha = clamp(vAlpha, 0.0, 1.0) * edge * uGain;
  color = vec4(c * alpha, alpha);
}`

export type Palette = [number, number, number][]

export interface Renderer {
  resize(width: number, height: number, ratio: number): void
  draw(points: Float32Array, samples: number, lines: number, palette: Palette, additive: boolean, width: number, gain: number): void
}

export function createRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' })
  if (!gl) return null

  const program = gl.createProgram()!
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Cordes :', gl.getProgramInfoLog(program))
    return null
  }
  gl.useProgram(program)

  const at = (name: string) => gl.getUniformLocation(program, name)
  const uSize = at('uSize')
  const uWidth = at('uWidth')
  const uSamples = at('uSamples')
  const uGain = at('uGain')
  const uColors = at('uColors')

  const buffer = gl.createBuffer()
  gl.bindVertexArray(gl.createVertexArray())
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  for (const [location, offset] of [[0, 0], [1, 16]] as const) {
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 16, offset)
    gl.vertexAttribDivisor(location, 1)
  }
  gl.enable(gl.BLEND)

  let allocated = 0
  let ratio = 1
  let size = [1, 1]

  return {
    resize(width, height, dpr) {
      ratio = dpr
      size = [width, height]
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      gl.viewport(0, 0, canvas.width, canvas.height)
    },
    draw(points, samples, lines, palette, additive, width, gain) {
      if (gl.isContextLost()) return
      if (points.byteLength > allocated) {
        gl.bufferData(gl.ARRAY_BUFFER, points.byteLength, gl.DYNAMIC_DRAW)
        allocated = points.byteLength
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, points)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.blendFunc(gl.ONE, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA)
      // Les coordonnées sont en pixels CSS ; l'épaisseur reste nette sur les écrans denses.
      gl.uniform2f(uSize, size[0]!, size[1]!)
      gl.uniform1f(uWidth, Math.max(width, 1 / ratio))
      gl.uniform1i(uSamples, samples)
      gl.uniform1f(uGain, gain)
      gl.uniform3fv(uColors, palette.flat())
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, samples * lines - 1)
    },
  }
}
