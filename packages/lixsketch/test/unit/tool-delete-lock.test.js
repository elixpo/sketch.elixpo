import { describe, expect, it, vi } from 'vitest'

function node(name) {
  return {
    name,
    children: [],
    parentNode: null,
    style: {},
    setAttribute: vi.fn(),
    getAttribute: () => null,
    appendChild(child) {
      child.parentNode?.removeChild?.(child)
      this.children.push(child)
      child.parentNode = this
      return child
    },
    removeChild(child) {
      this.children = this.children.filter(c => c !== child)
      child.parentNode = null
      return child
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    querySelector: () => null,
  }
}

const keydownListeners = []
const defs = node('defs')
const svgNode = node('svg')
svgNode.querySelector = selector => (selector === 'defs' ? defs : null)
svgNode.insertBefore = child => svgNode.appendChild(child)
svgNode.appendChild(defs)

globalThis.document = {
  addEventListener: (event, fn) => {
    if (event === 'keydown') keydownListeners.push(fn)
  },
  getElementById: () => null,
  querySelectorAll: () => [],
  createElementNS: (_ns, name) => node(name),
  body: { classList: { contains: () => true } },
}
globalThis.window = { currentZoom: 1 }
globalThis.svg = svgNode
globalThis.shapes = []
globalThis.currentShape = null
globalThis.disableAllSideBars = vi.fn()
globalThis.rough = { svg: () => ({}) }
globalThis.Circle = class {}
globalThis.Line = class {}
globalThis.Arrow = class {}

await import('../../src/tools/arrowTool.js')
await import('../../src/tools/circleTool.js')
await import('../../src/tools/lineTool.js')

function dispatchDelete() {
  for (const listener of keydownListeners) {
    listener({ key: 'Delete' })
  }
}

describe('tool Delete key guards for locked shapes', () => {
  it.each(['circle', 'line', 'arrow'])('does not delete a locked %s on Delete key', (shapeName) => {
    const group = node(`${shapeName}-group`)
    svgNode.appendChild(group)
    const shape = { shapeID: `${shapeName}-1`, shapeName, group, locked: true }
    globalThis.shapes = [shape]
    globalThis.currentShape = shape

    dispatchDelete()

    expect(globalThis.shapes).toEqual([shape])
    expect(globalThis.currentShape).toBe(shape)
    expect(group.parentNode).toBe(svgNode)
  })

  it.each(['circle', 'line', 'arrow'])('still deletes an unlocked %s on Delete key', (shapeName) => {
    const group = node(`${shapeName}-group`)
    svgNode.appendChild(group)
    const shape = { shapeID: `${shapeName}-2`, shapeName, group, locked: false }
    globalThis.shapes = [shape]
    globalThis.currentShape = shape

    dispatchDelete()

    expect(globalThis.shapes).toEqual([])
    expect(globalThis.currentShape).toBeNull()
    expect(group.parentNode).toBeNull()
  })
})
