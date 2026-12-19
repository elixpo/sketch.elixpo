import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SNAP_GRID_SIZE,
  applyDragSnap,
  calculateSnap,
  clearSnapGuides,
  getShapeBounds,
  snapValueToGrid,
} from '../../src/core/SnapGuides.js'

function makeFakeSvg() {
  const created = []
  const svg = {
    children: [],
    appendChild(child) {
      child.parentNode = svg
      svg.children.push(child)
      return child
    },
    removeChild(child) {
      const idx = svg.children.indexOf(child)
      if (idx !== -1) svg.children.splice(idx, 1)
      child.parentNode = null
    },
  }
  globalThis.document = {
    createElementNS(_ns, tag) {
      const attrs = new Map()
      const el = {
        tagName: tag,
        children: [],
        parentNode: null,
        firstChild: null,
        setAttribute(k, v) {
          attrs.set(k, String(v))
        },
        getAttribute(k) {
          return attrs.get(k) ?? null
        },
        appendChild(child) {
          child.parentNode = el
          el.children.push(child)
          el.firstChild = el.children[0] || null
          return child
        },
        removeChild(child) {
          const idx = el.children.indexOf(child)
          if (idx !== -1) el.children.splice(idx, 1)
          child.parentNode = null
          el.firstChild = el.children[0] || null
        },
      }
      created.push(el)
      return el
    },
  }
  globalThis.window = {
    svg,
    shapes: [],
    currentViewBox: { x: 0, y: 0, width: 1000, height: 800 },
  }
  return svg
}

describe('SnapGuides freehand bounds and grid snapping', () => {
  beforeEach(() => {
    makeFakeSvg()
    clearSnapGuides()
  })

  afterEach(() => {
    clearSnapGuides()
    delete globalThis.window
    delete globalThis.document
  })

  it('computes bounds for freehandStroke points and handles empty strokes', () => {
    const stroke = {
      shapeName: 'freehandStroke',
      points: [
        [10, 20, 0.5],
        [70, 50, 0.6],
        [30, 80, 0.4],
      ],
    }
    expect(getShapeBounds(stroke)).toEqual({
      left: 10,
      top: 20,
      right: 70,
      bottom: 80,
      cx: 40,
      cy: 50,
    })
    expect(getShapeBounds({ shapeName: 'freehandStroke', points: [] })).toBeNull()
  })

  it('rounds values to nearest grid step', () => {
    expect(snapValueToGrid(28, DEFAULT_SNAP_GRID_SIZE)).toBe(20)
    expect(snapValueToGrid(31, DEFAULT_SNAP_GRID_SIZE)).toBe(40)
    expect(snapValueToGrid(-14, 20)).toBe(-20)
  })

  it('steps smoothly along grid lines across incremental pointer drags', () => {
    const rect = { shapeName: 'rectangle', x: 100, y: 100, width: 40, height: 40 }
    globalThis.window.shapes = [rect]

    const dragStep = (dx, dy) => {
      rect.x += dx
      rect.y += dy
      const snap = calculateSnap(rect, false, rect.x, rect.y, {
        snapToObjects: false,
        snapToGrid: true,
        gridSize: 20,
      })
      rect.x += snap.dx
      rect.y += snap.dy
    }

    dragStep(3, 2)
    expect({ x: rect.x, y: rect.y }).toEqual({ x: 100, y: 100 })

    dragStep(5, 4)
    expect({ x: rect.x, y: rect.y }).toEqual({ x: 100, y: 100 })

    // Cumulative dx = 12 (> half of 20) advances cleanly to x = 120.
    dragStep(4, 6)
    expect({ x: rect.x, y: rect.y }).toEqual({ x: 120, y: 120 })
  })

  it('prefers smart object guides over grid when both are enabled and skips when both are disabled', () => {
    const target = {
      shapeName: 'freehandStroke',
      points: [
        [205, 50, 0.5],
        [245, 90, 0.5],
      ],
    }
    const moving = { shapeName: 'rectangle', x: 203, y: 107, width: 40, height: 40 }
    globalThis.window.shapes = [target, moving]

    const snap = calculateSnap(moving, false, 203, 107, {
      snapToObjects: true,
      snapToGrid: true,
      gridSize: 20,
    })
    // Left aligns with freehand target at x = 205 (+2), while Y snaps to grid at y = 100 (-7).
    expect(snap).toEqual({ dx: 2, dy: -7 })

    globalThis.window.__sketchStoreApi = {
      getState: vi.fn(() => ({ snapToObjects: false, snapToGrid: false })),
    }
    expect(applyDragSnap(moving, { shiftKey: false, clientX: 203, clientY: 107 })).toEqual({
      dx: 0,
      dy: 0,
    })

    globalThis.window.__sketchStoreApi = {
      getState: vi.fn(() => ({ snapToObjects: false, snapToGrid: true, gridSize: 20 })),
    }
    expect(applyDragSnap(moving, { shiftKey: false, clientX: 203, clientY: 107 })).toEqual({
      dx: -3,
      dy: -7,
    })
  })
})
