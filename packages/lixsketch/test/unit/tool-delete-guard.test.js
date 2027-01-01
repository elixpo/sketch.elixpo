import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isTypingTarget, shouldHandleToolDelete } from '../../src/EngineShortcuts.js'

describe('shouldHandleToolDelete and isTypingTarget', () => {
  it('blocks Delete inside text inputs, textareas, selects, and contentEditable elements', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true)
    expect(isTypingTarget({ tagName: 'input', type: 'search' })).toBe(true)
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)

    expect(
      shouldHandleToolDelete({
        key: 'Delete',
        defaultPrevented: false,
        target: { tagName: 'INPUT', type: 'text' },
      })
    ).toBe(false)
    expect(
      shouldHandleToolDelete({
        key: 'Delete',
        defaultPrevented: false,
        target: { tagName: 'TEXTAREA' },
      })
    ).toBe(false)
    expect(
      shouldHandleToolDelete({
        key: 'Delete',
        defaultPrevented: false,
        target: { tagName: 'SELECT' },
      })
    ).toBe(false)
    expect(
      shouldHandleToolDelete({
        key: 'Delete',
        defaultPrevented: false,
        target: { tagName: 'DIV', isContentEditable: true },
      })
    ).toBe(false)
  })

  it('respects defaultPrevented and modifier keys', () => {
    const body = { tagName: 'BODY' }
    expect(shouldHandleToolDelete({ key: 'Delete', defaultPrevented: true, target: body })).toBe(false)
    expect(shouldHandleToolDelete({ key: 'Delete', ctrlKey: true, target: body })).toBe(false)
    expect(shouldHandleToolDelete({ key: 'Delete', metaKey: true, target: body })).toBe(false)
    expect(shouldHandleToolDelete({ key: 'Delete', altKey: true, target: body })).toBe(false)
    expect(shouldHandleToolDelete({ key: 'Backspace', target: body })).toBe(false)
  })

  it('allows plain Delete on canvas, body, and non-text inputs', () => {
    expect(shouldHandleToolDelete({ key: 'Delete', target: { tagName: 'BODY' } })).toBe(true)
    expect(shouldHandleToolDelete({ key: 'Delete', target: { tagName: 'svg' } })).toBe(true)
    expect(
      shouldHandleToolDelete({
        key: 'Delete',
        target: { tagName: 'INPUT', type: 'checkbox' },
      })
    ).toBe(true)
  })
})

describe('tool keydown Delete integration guard', () => {
  const listeners = new Map()
  const removedNodes = []

  beforeEach(() => {
    listeners.clear()
    removedNodes.length = 0
    globalThis.document = {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, [])
        listeners.get(type).push(fn)
      },
      removeEventListener: vi.fn(),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { contains: () => true } },
    }
    globalThis.window = {
      shapes: [],
      multiSelection: { clearSelection: vi.fn() },
    }
    globalThis.svg = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: () => null,
      querySelectorAll: () => [],
      style: {},
      viewBox: { baseVal: { x: 0, y: 0, width: 800, height: 600 } },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    }
    globalThis.rough = { svg: () => ({}) }
    globalThis.shapes = globalThis.window.shapes
    globalThis.currentShape = null
    globalThis.currentZoom = 1
    globalThis.Arrow = function Arrow() {}
    globalThis.Circle = function Circle() {}
    globalThis.Frame = function Frame() {}
    globalThis.disableAllSideBars = vi.fn()
  })

  afterEach(() => {
    delete globalThis.document
    delete globalThis.window
    delete globalThis.svg
    delete globalThis.rough
    delete globalThis.shapes
    delete globalThis.currentShape
    delete globalThis.currentZoom
    delete globalThis.Arrow
    delete globalThis.Circle
    delete globalThis.Frame
    delete globalThis.disableAllSideBars
    vi.resetModules()
  })

  it('does not delete the active shape when Delete is pressed inside an input, but deletes on canvas focus', async () => {
    await import('../../src/tools/circleTool.js')
    await import('../../src/tools/frameTool.js')

    const frame = {
      shapeName: 'frame',
      containedShapes: [],
      group: {
        parentNode: { removeChild: () => removedNodes.push('frame') },
        remove: () => removedNodes.push('frame'),
      },
      clipPath: null,
      removeSelection: vi.fn(),
    }
    const circle = {
      shapeName: 'circle',
      group: {
        parentNode: { removeChild: () => removedNodes.push('circle') },
        remove: () => removedNodes.push('circle'),
      },
      removeSelection: vi.fn(),
    }
    globalThis.shapes.push(frame, circle)
    globalThis.currentShape = circle

    const keydownListeners = listeners.get('keydown') || []
    expect(keydownListeners.length).toBeGreaterThan(0)

    for (const fn of keydownListeners) {
      fn({ key: 'Delete', target: { tagName: 'INPUT', type: 'text' } })
    }
    expect(globalThis.shapes).toHaveLength(2)
    expect(globalThis.currentShape).toBe(circle)

    for (const fn of keydownListeners) {
      fn({ key: 'Delete', target: { tagName: 'BODY' } })
    }
    expect(globalThis.shapes).toEqual([frame])
    expect(globalThis.currentShape).toBeNull()
    expect(removedNodes).toEqual(['circle'])

    globalThis.currentShape = frame
    for (const fn of keydownListeners) {
      fn({ key: 'Delete', target: { tagName: 'TEXTAREA' } })
    }
    expect(globalThis.shapes).toEqual([frame])

    for (const fn of keydownListeners) {
      fn({ key: 'Delete', target: { tagName: 'BODY' } })
    }
    expect(globalThis.shapes).toHaveLength(0)
    expect(removedNodes).toEqual(['circle', 'frame'])
  })
})
