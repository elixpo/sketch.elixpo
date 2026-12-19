import { describe, expect, it } from 'vitest'
import {
  EXPORT_SCOPES,
  computeExportViewBox,
  getSelectedShapesForExport,
  parseSvgViewBox,
  pruneSvgCloneToSelection,
} from '../../src/core/ExportBounds.js'

function makeFakeElement(tagName, children = []) {
  const el = {
    tagName,
    children: [],
    parentNode: null,
    removed: false,
    appendChild(child) {
      child.parentNode = el
      el.children.push(child)
      return child
    },
    remove() {
      el.removed = true
      if (el.parentNode) {
        const idx = el.parentNode.children.indexOf(el)
        if (idx !== -1) el.parentNode.children.splice(idx, 1)
      }
    },
  }
  for (const c of children) el.appendChild(c)
  return el
}

describe('ExportBounds viewBox calculation', () => {
  const viewport = { x: -100, y: -50, width: 1200, height: 800 }

  it('returns normalized viewport when scope is viewport or shapes are empty', () => {
    expect(
      computeExportViewBox({
        scope: EXPORT_SCOPES.VIEWPORT,
        shapes: [{ shapeName: 'rectangle', x: 10, y: 20, width: 50, height: 30 }],
        viewport,
      })
    ).toEqual(viewport)

    expect(
      computeExportViewBox({
        scope: EXPORT_SCOPES.CONTENT,
        shapes: [],
        viewport,
      })
    ).toEqual(viewport)
  })

  it('computes tight padded union bounds across all shapes for content scope', () => {
    const shapes = [
      { shapeName: 'rectangle', x: 100, y: 80, width: 120, height: 60 },
      { shapeName: 'circle', x: 320, y: 200, rx: 30, ry: 40 },
    ]

    expect(
      computeExportViewBox({
        scope: EXPORT_SCOPES.CONTENT,
        shapes,
        viewport,
        padding: 20,
      })
    ).toEqual({
      x: 80,
      y: 60,
      width: 290,
      height: 200,
    })
  })

  it('scopes viewBox strictly to selectedShapes when scope is selection', () => {
    const a = { shapeName: 'rectangle', x: 10, y: 10, width: 40, height: 20 }
    const b = { shapeName: 'rectangle', x: 500, y: 400, width: 100, height: 50 }

    expect(
      computeExportViewBox({
        scope: EXPORT_SCOPES.SELECTION,
        shapes: [a, b],
        selectedShapes: [b],
        viewport,
        padding: 16,
      })
    ).toEqual({
      x: 484,
      y: 384,
      width: 132,
      height: 82,
    })
  })

  it('resolves selected shapes from multiSelection first and currentShape as fallback', () => {
    const a = { id: 'a', isSelected: true }
    const b = { id: 'b', isSelected: true }
    expect(getSelectedShapesForExport({ multiSelection: { selectedShapes: new Set([a, b]) } })).toEqual([a, b])
    expect(getSelectedShapesForExport({ currentShape: a })).toEqual([a])
    expect(getSelectedShapesForExport({ currentShape: { id: 'c', isSelected: false } })).toEqual([])
  })

  it('parses SVG viewBox attribute or baseVal', () => {
    expect(parseSvgViewBox({ getAttribute: () => '10 -20 400 300' })).toEqual({
      x: 10,
      y: -20,
      width: 400,
      height: 300,
    })
    expect(parseSvgViewBox({ getAttribute: () => null, viewBox: { baseVal: { x: 0, y: 0, width: 800, height: 600 } } })).toEqual({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
    })
  })
})

describe('pruneSvgCloneToSelection', () => {
  it('retains defs and selected shapes/frames while pruning unselected nodes', () => {
    const defs = makeFakeElement('defs')
    const unselectedNode = makeFakeElement('g')
    const selectedRectNode = makeFakeElement('g')
    const frameChildNode = makeFakeElement('g')
    const frameClip = makeFakeElement('g', [frameChildNode])
    const frameNode = makeFakeElement('g', [frameClip])
    const sourceSvg = makeFakeElement('svg', [defs, unselectedNode, selectedRectNode, frameNode])

    const defsClone = makeFakeElement('defs')
    const unselectedClone = makeFakeElement('g')
    const selectedRectClone = makeFakeElement('g')
    const frameChildClone = makeFakeElement('g')
    const frameClipClone = makeFakeElement('g', [frameChildClone])
    const frameClone = makeFakeElement('g', [frameClipClone])
    const cloneSvg = makeFakeElement('svg', [defsClone, unselectedClone, selectedRectClone, frameClone])

    const selectedRect = { group: selectedRectNode }
    const frameChild = { group: frameChildNode }
    const selectedFrame = {
      shapeName: 'frame',
      group: frameNode,
      clipGroup: frameClip,
      containedShapes: [frameChild],
    }

    pruneSvgCloneToSelection(cloneSvg, sourceSvg, [selectedRect, selectedFrame])

    expect(cloneSvg.children).toEqual([defsClone, selectedRectClone, frameClone])
    expect(unselectedClone.removed).toBe(true)
    expect(frameChildClone.removed).toBe(false)
  })
})
