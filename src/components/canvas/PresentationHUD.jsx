"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import useUIStore from '@/store/useUIStore'
import useSketchStore, { TOOLS } from '@/store/useSketchStore'
import { isTypingTarget } from '@elixpo/lixsketch/src/EngineShortcuts.js'
import { clearSelection } from '@elixpo/lixsketch/src/core/CanvasCommands.js'
import {
  captureViewportSnapshot,
  clampSlideIndex,
  focusPresentationFrame,
  getPresentationSlides,
  restoreViewportSnapshot,
  stepSlideIndex,
} from '@elixpo/lixsketch/src/core/PresentationMode.js'

export default function PresentationHUD() {
  const presentationMode = useUIStore((s) => s.presentationMode)
  const closePresentationMode = useUIStore((s) => s.closePresentationMode)
  const [slides, setSlides] = useState([])
  const [activeIndex, setActiveIndex] = useState(0)
  const snapshotRef = useRef(null)
  const prevToolRef = useRef(null)

  const goToSlide = useCallback((nextIndex, slideList) => {
    const list = slideList || slides
    if (!list.length) return
    const clamped = clampSlideIndex(nextIndex, list.length)
    setActiveIndex(clamped)
    focusPresentationFrame(list[clamped].frame, window)
  }, [slides])

  useEffect(() => {
    if (!presentationMode) return undefined

    const nextSlides = getPresentationSlides(window.shapes || [])
    if (nextSlides.length === 0) {
      closePresentationMode()
      return undefined
    }

    snapshotRef.current = captureViewportSnapshot(window)
    const sketchStore = useSketchStore.getState()
    prevToolRef.current = sketchStore.activeTool
    clearSelection(window)
    sketchStore.setActiveTool(TOOLS.PAN)

    setSlides(nextSlides)
    setActiveIndex(0)
    focusPresentationFrame(nextSlides[0].frame, window)

    return () => {
      if (snapshotRef.current) {
        restoreViewportSnapshot(snapshotRef.current, window)
        snapshotRef.current = null
      }
      if (prevToolRef.current) {
        useSketchStore.getState().setActiveTool(prevToolRef.current)
        prevToolRef.current = null
      }
      setSlides([])
      setActiveIndex(0)
    }
  }, [presentationMode, closePresentationMode])

  useEffect(() => {
    if (!presentationMode || slides.length === 0) return undefined

    const handleKeyDown = (event) => {
      if (isTypingTarget(event.target)) return

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closePresentationMode()
        return
      }
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.code === 'Space') {
        event.preventDefault()
        event.stopPropagation()
        goToSlide(stepSlideIndex(activeIndex, 1, slides.length))
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        event.stopPropagation()
        goToSlide(stepSlideIndex(activeIndex, -1, slides.length))
        return
      }
      if (event.key === 'Home') {
        event.preventDefault()
        event.stopPropagation()
        goToSlide(0)
        return
      }
      if (event.key === 'End') {
        event.preventDefault()
        event.stopPropagation()
        goToSlide(slides.length - 1)
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [presentationMode, slides, activeIndex, goToSlide, closePresentationMode])

  if (!presentationMode || slides.length === 0) return null

  const atStart = activeIndex <= 0
  const atEnd = activeIndex >= slides.length - 1

  return (
    <section
      aria-label="Presentation controls"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1200] flex items-center gap-2 px-3 py-2 rounded-2xl bg-surface/90 backdrop-blur-md border border-border-light shadow-2xl font-[lixFont]"
    >
      <button
        type="button"
        disabled={atStart}
        onClick={() => goToSlide(stepSlideIndex(activeIndex, -1, slides.length))}
        title="Previous slide (Left arrow)"
        aria-label="Previous slide"
        className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
          atStart
            ? 'text-text-dim/40 cursor-not-allowed'
            : 'text-text-secondary hover:text-text-primary hover:bg-surface-hover cursor-pointer'
        }`}
      >
        <i className="bx bx-chevron-left text-lg" aria-hidden="true" />
      </button>

      <div className="flex items-center gap-2 px-2">
        <select
          aria-label="Select slide"
          value={activeIndex}
          onChange={(e) => goToSlide(Number(e.target.value))}
          className="bg-transparent text-text-primary text-xs font-medium outline-none cursor-pointer max-w-[180px] truncate"
        >
          {slides.map((slide, idx) => (
            <option key={slide.id} value={idx} className="bg-surface text-text-primary">
              {slide.title}
            </option>
          ))}
        </select>
        <span className="text-text-dim text-xs tabular-nums whitespace-nowrap">
          {activeIndex + 1} / {slides.length}
        </span>
      </div>

      <button
        type="button"
        disabled={atEnd}
        onClick={() => goToSlide(stepSlideIndex(activeIndex, 1, slides.length))}
        title="Next slide (Right arrow / Space)"
        aria-label="Next slide"
        className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
          atEnd
            ? 'text-text-dim/40 cursor-not-allowed'
            : 'text-text-secondary hover:text-text-primary hover:bg-surface-hover cursor-pointer'
        }`}
      >
        <i className="bx bx-chevron-right text-lg" aria-hidden="true" />
      </button>

      <div className="w-px h-5 bg-border-light mx-0.5" />

      <button
        type="button"
        onClick={closePresentationMode}
        title="Exit presentation (Esc)"
        aria-label="Exit presentation"
        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
      >
        <i className="bx bx-x text-base" aria-hidden="true" />
        <span>Exit</span>
      </button>
    </section>
  )
}
