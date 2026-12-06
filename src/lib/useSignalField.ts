import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/*
  One full-screen shader plane: a dot lattice washed by a pointer-warped mint
  glow. No models, no post-processing, no textures. The loop stops when the
  canvas scrolls out of view or the tab is hidden, and everything is disposed
  on unmount.
*/

const vertexShader = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform vec2 uResolution;
  uniform vec2 uPointer;
  uniform float uTime;
  uniform float uIntensity;

  float dots(vec2 q, float scale) {
    vec2 g = fract(q * scale) - 0.5;
    return smoothstep(0.17, 0.0, length(g));
  }

  float lines(vec2 q, float scale) {
    vec2 g = abs(fract(q * scale) - 0.5);
    return smoothstep(0.05, 0.0, min(g.x, g.y));
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / uResolution;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = vec2(uv.x * aspect, uv.y);
    vec2 pointer = vec2(uPointer.x * aspect, uPointer.y);

    float warp = smoothstep(0.85, 0.0, distance(p, pointer));
    vec2 q = p + vec2(sin(p.y * 2.2 + uTime * 0.18), cos(p.x * 1.9 - uTime * 0.15)) * (0.012 + warp * 0.05);

    float lattice = dots(q, 26.0 + warp * 4.0);
    float guide = lines(q, 9.0) * 0.22;
    float pulse = 0.55 + 0.45 * sin(uTime * 0.5 + (q.x + q.y) * 1.6);
    float vignette = smoothstep(1.3, 0.12, length(p - vec2(aspect * 0.5, 0.45)));

    float alpha = (lattice * (0.26 + warp * 0.85) * pulse + guide * 0.14) * vignette * uIntensity;
    vec3 colour = mix(vec3(0.10, 0.42, 0.32), vec3(0.36, 0.95, 0.68), warp);

    gl_FragColor = vec4(colour, alpha * 0.95);
  }
`

export function useSignalField(onLost?: () => void) {
  const ref = useRef<HTMLCanvasElement>(null)
  const lost = useRef(onLost)
  lost.current = onLost

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' })
    } catch {
      lost.current?.()
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearAlpha(0)

    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const geometry = new THREE.PlaneGeometry(2, 2)
    const uniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uPointer: { value: new THREE.Vector2(0.62, 0.46) },
      uTarget: { value: new THREE.Vector2(0.62, 0.46) },
      uTime: { value: 0 },
      uIntensity: { value: 1 },
    }
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false })
    const mesh = new THREE.Mesh(geometry, material)
    scene.add(mesh)

    const resize = () => {
      const w = canvas.clientWidth || 1
      const h = canvas.clientHeight || 1
      renderer.setSize(w, h, false)
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      uniforms.uResolution.value.set(size.x, size.y)
    }

    const pointer = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      if (!r.width || !r.height) return
      uniforms.uTarget.value.set((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height)
    }

    const started = performance.now()
    let raf = 0
    let running = false
    let visible = true

    const tick = () => {
      if (document.hidden || !visible) {
        running = false
        return
      }
      uniforms.uTime.value = (performance.now() - started) / 1000
      uniforms.uPointer.value.lerp(uniforms.uTarget.value, 0.055)
      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }

    const start = () => {
      if (running) return
      running = true
      raf = requestAnimationFrame(tick)
    }

    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true
      if (visible) start()
    })
    io.observe(canvas)

    const onVisibility = () => {
      if (!document.hidden) start()
    }
    const onContextLost = (e: Event) => {
      e.preventDefault()
      cancelAnimationFrame(raf)
      running = false
      lost.current?.()
    }

    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    resize()
    start()

    window.addEventListener('pointermove', pointer, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    canvas.addEventListener('webglcontextlost', onContextLost)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      window.removeEventListener('pointermove', pointer)
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      scene.remove(mesh)
      geometry.dispose()
      material.dispose()
      renderer.dispose()
    }
  }, [])

  return ref
}
