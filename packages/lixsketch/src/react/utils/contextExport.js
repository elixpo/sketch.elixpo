import { DEFAULT_CANVAS_BACKGROUNDS } from './canvasBackgrounds.js'

export const CONTEXT_EXPORT_CLEANUP_SELECTOR = [
  '[data-selection]',
  '.selection-handle',
  '.resize-handle',
  '.rotation-handle',
  '.anchor',
  '.rotate-anchor',
  '.resize-anchor',
  '.rotation-anchor',
  '.selection-outline',
  '[fill="url(#grid-large)"]',
].join(', ')

export function resolveContextExportBackground(theme, canvasBackground) {
  if (
    typeof canvasBackground === 'string' &&
    canvasBackground.trim() &&
    canvasBackground.trim().toLowerCase() !== 'transparent'
  ) {
    return canvasBackground.trim()
  }
  return theme === 'light' ? DEFAULT_CANVAS_BACKGROUNDS.light : DEFAULT_CANVAS_BACKGROUNDS.dark
}

export function createCleanContextSVG(source = typeof window !== 'undefined' ? window.svg : null) {
  if (!source) return null
  const clone = source.cloneNode(true)
  for (const el of clone.querySelectorAll(CONTEXT_EXPORT_CLEANUP_SELECTOR)) {
    el.remove()
  }
  if (clone.style) {
    clone.style.background = 'none'
    clone.style.backgroundColor = 'transparent'
  }
  return clone
}

export function renderContextSvgToCanvas(
  clone,
  scale = 2,
  bgColor = null,
  sourceSvg = typeof window !== 'undefined' ? window.svg : null
) {
  return new Promise((resolve) => {
    const vb = clone?.viewBox?.baseVal || sourceSvg?.viewBox?.baseVal
    if (!clone || !vb?.width || !vb.height) {
      resolve(null)
      return
    }

    const width = Math.max(1, Math.ceil(vb.width * scale))
    const height = Math.max(1, Math.ceil(vb.height * scale))
    clone.setAttribute('width', width)
    clone.setAttribute('height', height)

    const svgData = new XMLSerializer().serializeToString(clone)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      resolve(null)
      return
    }
    ctx.scale(scale, scale)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const img = new Image()
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    img.onload = () => {
      if (bgColor) {
        ctx.fillStyle = bgColor
        ctx.fillRect(0, 0, vb.width, vb.height)
      }
      ctx.drawImage(img, 0, 0, vb.width, vb.height)
      URL.revokeObjectURL(url)
      resolve(canvas)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}
