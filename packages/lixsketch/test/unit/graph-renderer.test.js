import { describe, expect, it } from 'vitest'

import {
  GRAPH_COLORS,
  renderGraphPreviewSVG,
  renderGraphSVG,
} from '../../src/core/GraphRenderer.js'

describe('GraphRenderer', () => {
  it('renders a single SVG with default 600x400 dimensions and matching viewBox', () => {
    const svg = renderGraphSVG([{ expression: 'x^2' }])

    expect(svg.match(/<svg\b/g)).toHaveLength(1)
    expect(svg).toMatch(/^<svg\b[^>]*width="600"[^>]*height="400"[^>]*viewBox="0 0 600 400"/)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('<path ')
  })

  it('renderGraphPreviewSVG uses 520x380 dimensions and matching viewBox', () => {
    const svg = renderGraphPreviewSVG([{ expression: 'sin(x)' }])

    expect(svg.match(/<svg\b/g)).toHaveLength(1)
    expect(svg).toContain('width="520"')
    expect(svg).toContain('height="380"')
    expect(svg).toContain('viewBox="0 0 520 380"')
  })

  it('omits grid lines when showGrid is false while keeping tick labels and axes', () => {
    const withGrid = renderGraphSVG([{ expression: 'x' }], { showGrid: true })
    const withoutGrid = renderGraphSVG([{ expression: 'x' }], { showGrid: false })

    // Grid lines use stroke-width="0.5"; axes use stroke-width="1"
    expect(withGrid).toContain('stroke-width="0.5"')
    expect(withoutGrid).not.toContain('stroke-width="0.5"')
    expect(withoutGrid).toContain('stroke-width="1"')
    expect(withoutGrid).toContain('>0</text>')
    expect(withoutGrid).toContain('>-10</text>')
    expect(withoutGrid).toContain('>10</text>')
  })

  it('renders tick labels for the default range including 0 without float noise', () => {
    const svg = renderGraphSVG([{ expression: 'x' }])
    const tickLabels = [...svg.matchAll(/font-size="10"[^>]*>([^<]+)<\/text>/g)].map((m) => m[1])

    expect(tickLabels).toContain('0')
    expect(tickLabels.filter((l) => l === '0').length).toBeGreaterThanOrEqual(2)
    for (const label of tickLabels) {
      expect(label).not.toMatch(/\d+\.\d{4,}/)
      expect(label).not.toBe('-0')
    }
  })

  it('does not produce float noise on fractional tick steps like [-0.5, 0.5]', () => {
    const svg = renderGraphSVG([{ expression: 'x' }], {
      xMin: -0.5,
      xMax: 0.5,
      yMin: -0.5,
      yMax: 0.5,
    })
    const tickLabels = [...svg.matchAll(/font-size="10"[^>]*>([^<]+)<\/text>/g)].map((m) => m[1])

    expect(tickLabels).toContain('0')
    expect(tickLabels).toContain('0.3')
    expect(svg).not.toContain('0.30000000000000004')
  })

  it.each([
    { xMin: 5, xMax: 5, yMin: -10, yMax: 10 },
    { xMin: -10, xMax: 10, yMin: 3, yMax: 3 },
    { xMin: 0, xMax: 0, yMin: 0, yMax: 0 },
  ])('handles degenerate range %o without throwing or emitting NaN/Infinity', (settings) => {
    let svg
    expect(() => {
      svg = renderGraphSVG([{ expression: 'x + 1' }], settings)
    }).not.toThrow()

    expect(svg).not.toContain('NaN')
    expect(svg).not.toContain('Infinity')
  })

  it('escapes <, >, & and " in equation legend text', () => {
    const expr = 'x < 1 & x > 0 "test"'
    const svg = renderGraphSVG([{ expression: expr }])

    expect(svg).toContain('x &lt; 1 &amp; x &gt; 0 &quot;test&quot;')
    expect(svg).not.toContain(expr)
  })

  it('does not throw on unparseable or empty equations', () => {
    expect(() => {
      const svg = renderGraphSVG([
        { expression: 'not a valid math expr ???' },
        { expression: '   ' },
        { expression: '' },
      ])
      expect(svg).toMatch(/^<svg\b/)
    }).not.toThrow()
  })

  it('cycles GRAPH_COLORS when equation color is omitted', () => {
    const equations = Array.from({ length: GRAPH_COLORS.length + 1 }, (_, i) => ({
      expression: `x + ${i}`,
    }))
    const svg = renderGraphSVG(equations)

    expect(svg).toContain(`stroke="${GRAPH_COLORS[0]}"`)
    expect(svg).toContain(`stroke="${GRAPH_COLORS[1]}"`)
  })
})
