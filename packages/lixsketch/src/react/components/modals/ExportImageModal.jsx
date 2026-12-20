"use client"

import { useState, useEffect, useRef, useCallback } from 'react'
import useUIStore from '../../store/useUIStore'
import {
  DEFAULT_EXPORT_PADDING,
  EXPORT_SCOPES,
  computeExportViewBox,
  getSelectedShapesForExport,
  parseSvgViewBox,
  pruneSvgCloneToSelection,
} from '../../../core/ExportBounds.js'

const SCALES = [1, 2, 3]

function getCleanSVG(scope = EXPORT_SCOPES.VIEWPORT) {
  const svgEl = window.svg
  if (!svgEl) return null
  const selectedShapes = getSelectedShapesForExport(window)
  const clone = svgEl.cloneNode(true)
  if (scope === EXPORT_SCOPES.SELECTION && selectedShapes.length > 0) {
    pruneSvgCloneToSelection(clone, svgEl, selectedShapes)
  }
  clone.querySelectorAll(
    '[data-selection], .selection-handle, .resize-handle, .rotation-handle, .anchor, .rotate-anchor, .resize-anchor, .rotation-anchor, .selection-outline, [fill="url(#grid-large)"]'
  ).forEach((el) => el.remove())

  const exportViewBox = computeExportViewBox({
    scope,
    shapes: window.shapes || [],
    selectedShapes,
    viewport: parseSvgViewBox(svgEl),
    padding: DEFAULT_EXPORT_PADDING,
    win: window,
  })
  clone.setAttribute(
    'viewBox',
    `${exportViewBox.x} ${exportViewBox.y} ${exportViewBox.width} ${exportViewBox.height}`
  )
  return { clone, viewBox: exportViewBox }
}

function renderToCanvas(clone, viewBox, scale, bgColor) {
  return new Promise((resolve) => {
    const svgData = new XMLSerializer().serializeToString(clone)
    const vb = viewBox || parseSvgViewBox(clone) || window.svg.viewBox.baseVal
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(vb.width * scale))
    canvas.height = Math.max(1, Math.ceil(vb.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)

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

export default function ExportImageModal() {
  const open = useUIStore((s) => s.exportImageModalOpen)
  const toggleModal = useUIStore((s) => s.toggleExportImageModal)

  const [scale, setScale] = useState(2)
  const [bgMode, setBgMode] = useState('dark') // 'dark' | 'light' | 'none'
  const [scope, setScope] = useState(EXPORT_SCOPES.CONTENT)
  const [hasSelection, setHasSelection] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(null)
  const previewRef = useRef(null)

  const getBgColor = useCallback(() => {
    if (bgMode === 'dark') return '#121212'
    if (bgMode === 'light') return '#ffffff'
    return null // transparent
  }, [bgMode])

  useEffect(() => {
    if (!open) return
    const selectionAvailable = getSelectedShapesForExport().length > 0
    setHasSelection(selectionAvailable)
    setScope(selectionAvailable ? EXPORT_SCOPES.SELECTION : EXPORT_SCOPES.CONTENT)
  }, [open])

  // Generate preview whenever settings change
  useEffect(() => {
    if (!open) return
    let cancelled = false

    const generate = async () => {
      const prepared = getCleanSVG(scope)
      if (!prepared) return
      // Preview at 1x for speed
      const canvas = await renderToCanvas(prepared.clone, prepared.viewBox, 1, getBgColor())
      if (cancelled || !canvas) return
      setPreviewUrl(canvas.toDataURL('image/png'))
    }
    generate()

    return () => { cancelled = true }
  }, [open, bgMode, getBgColor, scope])

  if (!open) return null

  const handleExportPNG = async () => {
    const prepared = getCleanSVG(scope)
    if (!prepared) return
    const canvas = await renderToCanvas(prepared.clone, prepared.viewBox, scale, getBgColor())
    if (!canvas) return

    canvas.toBlob((blob) => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `lixsketch-export-${scale}x.png`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    }, 'image/png')
    toggleModal()
  }

  const handleExportSVG = () => {
    const prepared = getCleanSVG(scope)
    if (!prepared) return
    const { clone, viewBox: vb } = prepared
    // Apply background as a rect if needed
    const bg = getBgColor()
    if (bg) {
      const ns = 'http://www.w3.org/2000/svg'
      const rect = document.createElementNS(ns, 'rect')
      rect.setAttribute('x', vb.x)
      rect.setAttribute('y', vb.y)
      rect.setAttribute('width', vb.width)
      rect.setAttribute('height', vb.height)
      rect.setAttribute('fill', bg)
      clone.insertBefore(rect, clone.firstChild)
    }
    const svgData = new XMLSerializer().serializeToString(clone)
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'lixsketch-export.svg'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    toggleModal()
  }

  const handleCopyPNG = async () => {
    const prepared = getCleanSVG(scope)
    if (!prepared) return
    const canvas = await renderToCanvas(prepared.clone, prepared.viewBox, scale, getBgColor())
    if (!canvas) return

    canvas.toBlob((blob) => {
      if (!blob) return
      navigator.clipboard
        .write([new ClipboardItem({ 'image/png': blob })])
        .catch((err) => console.warn('Clipboard write failed:', err))
    }, 'image/png')
    toggleModal()
  }

  const handleCopySVG = () => {
    const prepared = getCleanSVG(scope)
    if (!prepared) return
    const svgData = new XMLSerializer().serializeToString(prepared.clone)
    navigator.clipboard.writeText(svgData).catch((err) =>
      console.warn('Clipboard write failed:', err)
    )
    toggleModal()
  }

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center font-[lixFont]"
      onClick={toggleModal}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

      <div
        className="relative bg-surface-card border border-border-light rounded-2xl w-full max-w-[720px] mx-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <h2 className="text-text-primary text-base font-medium">Export Image</h2>
          <button
            onClick={toggleModal}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-hover transition-all duration-200"
          >
            <i className="bx bx-x text-xl" />
          </button>
        </div>

        <hr className="border-border-light mx-6" />

        {/* Body - two columns */}
        <div className="flex gap-0">
          {/* Left - Preview */}
          <div className="flex-1 p-6 flex items-center justify-center min-h-[300px]">
            <div
              ref={previewRef}
              className="w-full max-h-[320px] rounded-xl overflow-hidden border border-border-light flex items-center justify-center"
              style={{ background: bgMode === 'none' ? 'repeating-conic-gradient(#2a2a35 0% 25%, #1e1e28 0% 50%) 0 0 / 16px 16px' : getBgColor() }}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Export preview"
                  className="w-full h-full object-contain max-h-[320px]"
                />
              ) : (
                <span className="text-text-dim text-xs">Generating preview...</span>
              )}
            </div>
          </div>

          {/* Right - Controls */}
          <div className="w-[240px] border-l border-border-light p-5 flex flex-col gap-5">
            {/* Scope */}
            <div>
              <p className="text-text-dim text-xs uppercase tracking-wider mb-2">Area</p>
              <div className="flex items-center gap-1">
                {[
                  { value: EXPORT_SCOPES.CONTENT, label: 'Content', disabled: false },
                  { value: EXPORT_SCOPES.SELECTION, label: 'Selection', disabled: !hasSelection },
                  { value: EXPORT_SCOPES.VIEWPORT, label: 'Viewport', disabled: false },
                ].map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    disabled={opt.disabled}
                    onClick={() => setScope(opt.value)}
                    className={`flex-1 py-1.5 rounded-lg text-xs transition-all duration-200 ${
                      opt.disabled
                        ? 'text-text-dim/40 cursor-not-allowed'
                        : scope === opt.value
                          ? 'bg-accent text-text-primary'
                          : 'text-text-muted hover:bg-surface-hover'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Background */}
            <div>
              <p className="text-text-dim text-xs uppercase tracking-wider mb-2">Background</p>
              <div className="flex items-center gap-1">
                {[
                  { value: 'dark', label: 'Dark', icon: 'bxs-moon' },
                  { value: 'light', label: 'Light', icon: 'bxs-sun' },
                  { value: 'none', label: 'None', icon: 'bx-hide' },
                ].map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => setBgMode(opt.value)}
                    className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs transition-all duration-200 ${
                      bgMode === opt.value
                        ? 'bg-accent text-text-primary'
                        : 'text-text-muted hover:bg-surface-hover'
                    }`}
                  >
                    <i className={`bx ${opt.icon} text-xs`} />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scale */}
            <div>
              <p className="text-text-dim text-xs uppercase tracking-wider mb-2">Scale</p>
              <div className="flex items-center gap-1">
                {SCALES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setScale(s)}
                    className={`flex-1 py-1.5 rounded-lg text-xs transition-all duration-200 ${
                      scale === s
                        ? 'bg-accent text-text-primary'
                        : 'text-text-muted hover:bg-surface-hover'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>

            <hr className="border-border-light" />

            {/* Export buttons */}
            <div className="flex flex-col gap-2">
              <button
                onClick={handleExportPNG}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg bg-accent-blue hover:bg-accent-blue-hover text-text-primary text-xs transition-all duration-200"
              >
                <i className="bx bx-image text-sm" />
                Export as PNG
              </button>
              <button
                onClick={handleExportSVG}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg bg-surface hover:bg-surface-hover border border-border text-text-secondary text-xs transition-all duration-200"
              >
                <i className="bx bx-code-alt text-sm" />
                Export as SVG
              </button>
            </div>

            <hr className="border-border-light" />

            {/* Clipboard buttons */}
            <div className="flex flex-col gap-2">
              <button
                onClick={handleCopyPNG}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-text-secondary text-xs hover:bg-surface-hover border border-border transition-all duration-200"
              >
                <i className="bx bx-clipboard text-sm" />
                Copy as PNG
              </button>
              <button
                onClick={handleCopySVG}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-text-secondary text-xs hover:bg-surface-hover border border-border transition-all duration-200"
              >
                <i className="bx bx-copy text-sm" />
                Copy as SVG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
