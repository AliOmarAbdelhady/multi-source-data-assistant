import { useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'

// The same cubic defines the return rail and the centre of the moving drop.
// Use the measured width so its radius stays circular on both phone and desktop.
export function Drop({ index, target, running }: { index: number, target: number, running: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const rail = useRef<SVGPathElement>(null)
  const neck = useRef<SVGPathElement>(null)
  const bead = useRef<SVGGElement>(null)
  const previous = useRef(index)
  const reduce = useReducedMotion()

  useLayoutEffect(() => {
    const el = svg.current!
    const bridge = neck.current!
    const drop = bead.current!
    const start = previous.current
    previous.current = index
    let frame = 0
    const returning = start === 3 && index < 3
    const width = el.clientWidth
    const x = (i: number, w = width) => (i + .5) * w / 4
    function drawRail() {
      const w = el.clientWidth
      const a = x(3, w), b = x(target, w)
      const tip = b + (a - b) * .056
      rail.current!.setAttribute('d', `M${a} 78 C${a} -2 ${b} -2 ${b} 78 M${tip - 2} 36 l2 8 8 -3`)
    }
    drawRail()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(drawRail)
    observer.observe(el)
    if (!reduce && running && start >= 0 && start !== index) {
      const begin = performance.now()
      const duration = returning ? 620 : 460
      const dx = x(index) - x(start)
      function move(time: number) {
        const t = Math.min(1, Math.max(0, (time - begin) / duration))
        const ease = t * t * (3 - 2 * t)
        const px = x(start) + dx * ease
        const py = returning ? 78 - 240 * t * (1 - t) : 78
        const angle = returning ? Math.atan2(480 * t - 240, dx * 6 * t * (1 - t)) * 180 / Math.PI : 0
        // Pinch off a short bridge as the drop leaves, then grow it in reverse
        // at the receiving circle. Only the local SVG changes on each frame.
        const anchor = x(t < .5 ? start : index)
        const distance = Math.hypot(px - anchor, py - 78)
        const rotation = Math.atan2(py - 78, px - anchor) * 180 / Math.PI
        const radius = Math.max(0, 13 * (1 - distance / 64))
        const mid = (distance + 20) / 2
        bridge.style.opacity = String(Math.min(1, radius / 3))
        bridge.setAttribute('transform', `translate(${anchor} 78) rotate(${rotation})`)
        bridge.setAttribute('d', `M18 -20 Q${mid} 0 ${distance} ${-radius} V${radius} Q${mid} 0 18 20Z`)
        const stretch = Math.sin(Math.PI * t)
        drop.setAttribute('transform', `translate(${px} ${py}) rotate(${angle}) scale(${1 + stretch * .65} ${1 - stretch * .38})`)
        drop.style.opacity = t < 1 ? '1' : '0'
        if (t < 1) frame = requestAnimationFrame(move)
      }
      frame = requestAnimationFrame(move)
    }
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      drop.style.opacity = '0'
      bridge.style.opacity = '0'
    }
  }, [index, target, running, reduce])

  return <svg className="flight" ref={svg} aria-hidden="true">
    <path ref={rail} visibility={target < 0 ? 'hidden' : 'visible'} fill="none" stroke="currentColor" />
    <path ref={neck} fill="currentColor" style={{ opacity: 0 }} />
    <g ref={bead} style={{ opacity: 0 }}>
      <path fill="currentColor" d="M-21 0C-10-1 -8-13 2-13A13 13 0 1 1 2 13C-8 13 -10 1 -21 0Z" />
      <ellipse cx="5" cy="-6" rx="5" ry="2.5" fill="white" opacity=".7" />
    </g>
  </svg>
}
