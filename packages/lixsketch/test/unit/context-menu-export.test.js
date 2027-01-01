import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CANVAS_BACKGROUNDS } from '../../src/react/utils/canvasBackgrounds.js'
import {
  CONTEXT_EXPORT_CLEANUP_SELECTOR,
  createCleanContextSVG,
  renderContextSvgToCanvas,
  resolveContextExportBackground,
} from '../../src/react/utils/contextExport.js'

describe('contextExport helpers', () => {
  afterEach(() => {
    delete globalThis.XMLSerializer
    delete globalThis.Image
    delete globalThis.document
  })

  it('resolves active canvasBackground or theme defaults instead of hardcoded #121212', () => {
    expect(resolveContextExportBackground('light', null)).toBe(DEFAULT_CANVAS_BACKGROUNDS.light)
    expect(resolveContextExportBackground('dark', '')).toBe(DEFAULT_CANVAS_BACKGROUNDS.dark)
    expect(resolveContextExportBackground('light', 'transparent')).toBe(
      DEFAULT_CANVAS_BACKGROUNDS.light
    )
    expect(resolveContextExportBackground('light', '#F5EED2')).toBe('#F5EED2')
  })

  it('strips selection handles and grid overlay and resets inline SVG background', () => {
    const removed = []
    const clone = {
      style: { background: '#15111f', backgroundColor: '#15111f' },
      querySelectorAll(selector) {
        expect(selector).toBe(CONTEXT_EXPORT_CLEANUP_SELECTOR)
        expect(selector).toContain('[fill="url(#grid-large)"]')
        expect(selector).toContain('.selection-outline')
        expect(selector).toContain('.anchor')
        return [
          { remove: () => removed.push('grid') },
          { remove: () => removed.push('outline') },
        ]
      },
    }
    const source = {
      cloneNode(deep) {
        expect(deep).toBe(true)
        return clone
      },
    }

    const result = createCleanContextSVG(source)
    expect(result).toBe(clone)
    expect(removed).toEqual(['grid', 'outline'])
    expect(clone.style.background).toBe('none')
    expect(clone.style.backgroundColor).toBe('transparent')
  })

  it('sets explicit intrinsic SVG dimensions and fills resolved background when rasterizing', async () => {
    const attrs = new Map()
    const fillRectCalls = []
    const drawImageCalls = []
    const ctx = {
      fillStyle: null,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      scale: vi.fn(),
      fillRect: (...args) => fillRectCalls.push(args),
      drawImage: (...args) => drawImageCalls.push(args),
    }
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
    }
    const clone = {
      viewBox: { baseVal: { x: 0, y: 0, width: 400, height: 250 } },
      setAttribute(name, value) {
        attrs.set(name, value)
      },
    }

    globalThis.document = { createElement: () => canvas }
    globalThis.XMLSerializer = class {
      serializeToString() {
        return '<svg />'
      }
    }
    globalThis.Image = class {
      set src(_value) {
        queueMicrotask(() => this.onload?.())
      }
    }
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const rendered = await renderContextSvgToCanvas(clone, 2, '#FAFAF9')

    expect(rendered).toBe(canvas)
    expect(attrs.get('width')).toBe(800)
    expect(attrs.get('height')).toBe(500)
    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(500)
    expect(ctx.fillStyle).toBe('#FAFAF9')
    expect(fillRectCalls).toEqual([[0, 0, 400, 250]])
    expect(drawImageCalls).toHaveLength(1)
    expect(ctx.imageSmoothingEnabled).toBe(true)
    expect(ctx.imageSmoothingQuality).toBe('high')
    expect(createUrlSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock')

    createUrlSpy.mockRestore()
    revokeUrlSpy.mockRestore()
  })
})
