import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

// Rounded-rectangle normal field adapted from apple-liquid-glass/assets/refraction.js.
/*
MIT License

Copyright (c) 2026 Xenit (Mehmet)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
function rim(width: number, height: number, radius: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + .5 - width / 2
      const dy = y + .5 - height / 2
      const nx = Math.max(0, Math.abs(dx) - width / 2 + radius)
      const ny = Math.max(0, Math.abs(dy) - height / 2 + radius)
      const length = Math.hypot(nx, ny)
      const t = Math.max(0, 1 - (radius - length) / 17)
      const pull = 127 * Math.pow(t * t * (3 - 2 * t), 1.6) / (length || 1)
      const i = (width * y + x) * 4
      image.data[i] = 128 - Math.sign(dx) * nx * pull
      image.data[i + 1] = 128 - Math.sign(dy) * ny * pull
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

export function Glass({ children, className }: { children: ReactNode, className: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  const [map, setMap] = useState('')
  useLayoutEffect(() => {
    if (!/Chrome\//.test(navigator.userAgent) || !CSS.supports('backdrop-filter', 'url(#a)')) return
    const el = ref.current!
    const observer = new ResizeObserver(() => {
      const { offsetWidth: w, offsetHeight: h } = el
      if (w && h) setMap(rim(w, h, Math.min(h / 2, parseFloat(getComputedStyle(el).borderRadius))))
    })
    const media = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)')
    function update() {
      if (media.matches) { observer.disconnect(); setMap('') }
      else observer.observe(el)
    }
    update()
    media.addEventListener('change', update)
    return () => { observer.disconnect(); media.removeEventListener('change', update) }
  }, [])
  return <div ref={ref} className={'glass ' + className} style={{ backdropFilter: map ? 'url(#' + id + ') blur(3px) saturate(160%)' : undefined }}>
    {map && <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feImage href={map} preserveAspectRatio="none" result="rim" />
        <feGaussianBlur in="rim" stdDeviation="2" result="lens" />
        <feDisplacementMap in="SourceGraphic" in2="lens" scale="29" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>}
    {children}
  </div>
}
