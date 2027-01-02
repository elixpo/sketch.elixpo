import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from '@vitest/browser/context'
import rough from 'roughjs'

let canvas, history, textTool, codeTool, Frame, Rectangle, Arrow

beforeEach(async () => {
  canvas = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  canvas.id = 'freehand-canvas'
  canvas.setAttribute('viewBox', '0 0 1000 600')
  canvas.style.cssText = 'width:1000px;height:600px;position:absolute;left:0;top:0'
  document.body.appendChild(canvas)

  const sidebar = () => document.createElement('div')
  for (const [name, value] of Object.entries({
    svg: canvas,
    shapes: [],
    currentShape: null,
    currentZoom: 1,
    currentViewBox: canvas.viewBox.baseVal,
    rough,
    isSelectionToolActive: false,
    isTextToolActive: true,
    isTextInCodeMode: false,
    disableAllSideBars: () => {},
    toolExtraPopup: () => {},
    textSideBar: sidebar(),
    frameSideBar: sidebar(),
    squareSideBar: sidebar(),
    arrowSideBar: sidebar(),
  })) vi.stubGlobal(name, value)

  history = await import('../../src/core/UndoRedo.js')
  history.setTextReferences(null, null, canvas)
  history.clearUndoHistory()
  vi.stubGlobal('pushDeleteAction', history.pushDeleteAction)
  const arrowTool = await import('../../src/tools/arrowTool.js')
  vi.stubGlobal('cleanupAttachments', arrowTool.cleanupAttachments)
  ;({ Arrow } = await import('../../src/shapes/Arrow.js'))
  ;({ Frame } = await import('../../src/shapes/Frame.js'))
  ;({ Rectangle } = await import('../../src/shapes/Rectangle.js'))
  vi.stubGlobal('Arrow', Arrow)
  vi.stubGlobal('TextShape', (await import('../../src/shapes/TextShape.js')).TextShape)
  vi.stubGlobal('CodeShape', (await import('../../src/shapes/CodeShape.js')).CodeShape)
  textTool = await import('../../src/tools/textTool.js')
  codeTool = await import('../../src/tools/codeTool.js')
})

afterEach(() => {
  document.querySelectorAll('.svg-text-editor, .svg-code-container').forEach((el) => el.remove())
  history.clearUndoHistory()
  canvas.remove()
  vi.unstubAllGlobals()
})

// Each tool: how to open a new block, and how to reopen an existing one.
const blocks = {
  text: {
    selector: '.svg-text-editor',
    add() {
      window.isTextToolActive = true
      window.isSelectionToolActive = false
      canvas.addEventListener('pointerdown', textTool.handleTextMouseDown, { once: true })
      canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 150 }))
    },
    edit: (shape) => textTool.enterEditMode(shape.group),
  },
  code: {
    selector: '.svg-code-editor',
    add: () => codeTool.addCodeBlock(new PointerEvent('pointerdown', { clientX: 200, clientY: 150 })),
    edit: (shape) => codeTool.makeCodeEditable(shape.group.querySelector('text'), shape.group),
  },
}

// Sets the open editor's text, then closes it with Escape.
async function finishEditing(kind, text) {
  const editor = () => document.querySelector(blocks[kind].selector)
  // Editors focus themselves shortly after opening; typing sooner races that.
  await vi.waitFor(() => expect(document.activeElement).toBe(editor()))
  await userEvent.fill(editor(), text)
  await userEvent.keyboard('{Escape}')
  expect(editor()).toBeNull()
}

async function addBlock(kind, text) {
  blocks[kind].add()
  const shape = window.shapes.at(-1)
  await finishEditing(kind, text)
  return shape
}

async function clearBlock(kind, shape) {
  blocks[kind].edit(shape)
  await finishEditing(kind, '')
}

const expectOnCanvas = (shape, parent = canvas) => {
  expect(window.shapes).toContain(shape)
  expect(shape.group.parentNode).toBe(parent)
  expect(shape.group.style.display).not.toBe('none')
  expect(shape.group.textContent).toContain('my notes')
}

describe.each(['text', 'code'])('closing a %s block empty (issue #539)', (kind) => {
  it('restores a cleared block on undo, and removes it again on redo', async () => {
    const shape = await addBlock(kind, 'my notes')
    await clearBlock(kind, shape)
    expect(window.shapes).toEqual([])
    expect(shape.group.isConnected).toBe(false)

    history.undo()
    expect(window.shapes).toEqual([shape])
    expectOnCanvas(shape)

    history.redo()
    expect(window.shapes).toEqual([])
    expect(shape.group.isConnected).toBe(false)

    history.undo()
    expectOnCanvas(shape)
  })

  it('leaves no undo step for a block closed without typing', async () => {
    const rect = new Rectangle(500, 400, 100, 80)
    window.shapes.push(rect)
    history.pushCreateAction(rect)

    await addBlock(kind, '')
    expect(window.shapes).toEqual([rect])
    expect(canvas.querySelector(`[data-type="${kind}-group"]`)).toBeNull()

    history.undo()
    expect(window.shapes).toEqual([])
  })

  it('puts a cleared block back in its frame', async () => {
    const frame = new Frame(40, 40, 400, 300, { frameName: 'Notes' })
    window.shapes.push(frame)
    const shape = await addBlock(kind, 'my notes')
    frame.addShapeToFrame(shape)

    await clearBlock(kind, shape)
    expect(window.shapes).toEqual([frame])
    expect(frame.containedShapes).toEqual([])

    history.undo()
    expect(frame.containedShapes).toEqual([shape])
    expectOnCanvas(shape, frame.clipGroup)
  })

  it('detaches an arrow from a cleared block and reattaches it on undo', async () => {
    const shape = await addBlock(kind, 'my notes')
    const arrow = new Arrow({ x: 500, y: 400 }, { x: 300, y: 160 })
    window.shapes.push(arrow)
    arrow.attachToShape(false, shape, { side: 'right', point: { x: 300, y: 160 }, offset: { x: 0, y: 0 } })
    expect(arrow.attachedToEnd.shape).toBe(shape)

    await clearBlock(kind, shape)
    expect(arrow.attachedToEnd).toBeNull()

    history.undo()
    expect(arrow.attachedToEnd.shape).toBe(shape)
  })
})
