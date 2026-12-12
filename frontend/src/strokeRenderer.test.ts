import { describe, expect, it } from 'vitest'
import {
  clampStrokeWidth,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH,
  filterFinitePoints,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  renderArtworkStrokes,
  renderStrokePath,
  sanitizeStrokeColor,
  scaleStrokeToStage,
  SYNTHETIC_TEST_STROKES,
  type StrokePath,
} from './strokeRenderer'

interface RecordedCall {
  method: string
  args: unknown[]
}

function makeMockCanvasContext() {
  const calls: RecordedCall[] = []

  const ctx = {
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    save: () => calls.push({ method: 'save', args: [] }),
    restore: () => calls.push({ method: 'restore', args: [] }),
    clearRect: (x: number, y: number, w: number, h: number) =>
      calls.push({ method: 'clearRect', args: [x, y, w, h] }),
    beginPath: () => calls.push({ method: 'beginPath', args: [] }),
    moveTo: (x: number, y: number) => calls.push({ method: 'moveTo', args: [x, y] }),
    lineTo: (x: number, y: number) => calls.push({ method: 'lineTo', args: [x, y] }),
    arc: (x: number, y: number, r: number, start: number, end: number) =>
      calls.push({ method: 'arc', args: [x, y, r, start, end] }),
    stroke: () => calls.push({ method: 'stroke', args: [] }),
    fill: () => calls.push({ method: 'fill', args: [] }),
  }

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    raw: ctx,
    calls,
  }
}

describe('stroke data invariants', () => {
  it('clamps stroke widths and falls back for non-positive or non-finite values', () => {
    expect(clampStrokeWidth(12)).toBe(12)
    expect(clampStrokeWidth(0.2)).toBe(MIN_STROKE_WIDTH)
    expect(clampStrokeWidth(200)).toBe(MAX_STROKE_WIDTH)
    expect(clampStrokeWidth(0)).toBe(DEFAULT_STROKE_WIDTH)
    expect(clampStrokeWidth(-5)).toBe(DEFAULT_STROKE_WIDTH)
    expect(clampStrokeWidth(Number.NaN)).toBe(DEFAULT_STROKE_WIDTH)
  })

  it('sanitizes stroke colors and falls back when blank', () => {
    expect(sanitizeStrokeColor('  #ff5500  ')).toBe('#ff5500')
    expect(sanitizeStrokeColor('   ')).toBe(DEFAULT_STROKE_COLOR)
  })

  it('filters out non-finite points without mutating input array', () => {
    const input = [
      { x: 10, y: 20 },
      { x: Number.NaN, y: 30 },
      { x: 40, y: Number.POSITIVE_INFINITY },
      { x: 50, y: 60 },
    ]

    expect(filterFinitePoints(input)).toEqual([
      { x: 10, y: 20 },
      { x: 50, y: 60 },
    ])
    expect(input).toHaveLength(4)
  })

  it('scales normalized strokes to stage size without mutating original stroke', () => {
    const original: StrokePath = {
      id: 'test-1',
      color: ' #06b6d4 ',
      width: 10,
      points: [
        { x: 0.25, y: 0.5 },
        { x: 0.75, y: 0.25 },
      ],
    }

    const scaled = scaleStrokeToStage(original, { width: 800, height: 400 })
    expect(scaled).toEqual({
      id: 'test-1',
      color: '#06b6d4',
      width: 10,
      points: [
        { x: 200, y: 200 },
        { x: 600, y: 100 },
      ],
    })
    expect(original.points[0]).toEqual({ x: 0.25, y: 0.5 })

    expect(scaleStrokeToStage(original, { width: 0, height: 400 })).toBeNull()
    expect(scaleStrokeToStage({ ...original, points: [] }, { width: 800, height: 400 })).toBeNull()
  })
})

describe('renderStrokePath & renderArtworkStrokes', () => {
  it('renders a multi-point path with round caps and round joins', () => {
    const { ctx, raw, calls } = makeMockCanvasContext()
    const stroke: StrokePath = {
      id: 'path-1',
      color: '#14b8a6',
      width: 12,
      points: [
        { x: 10, y: 20 },
        { x: 50, y: 80 },
        { x: 90, y: 20 },
      ],
    }

    const drew = renderStrokePath(ctx, stroke)

    expect(drew).toBe(true)
    expect(raw.lineCap).toBe('round')
    expect(raw.lineJoin).toBe('round')
    expect(raw.strokeStyle).toBe('#14b8a6')
    expect(raw.lineWidth).toBe(12)
    expect(calls).toEqual([
      { method: 'save', args: [] },
      { method: 'beginPath', args: [] },
      { method: 'moveTo', args: [10, 20] },
      { method: 'lineTo', args: [50, 80] },
      { method: 'lineTo', args: [90, 20] },
      { method: 'stroke', args: [] },
      { method: 'restore', args: [] },
    ])
  })

  it('renders a single-point stroke as a filled circle and ignores empty strokes', () => {
    const emptyMock = makeMockCanvasContext()
    expect(
      renderStrokePath(emptyMock.ctx, { id: 'empty', color: '#000', width: 8, points: [] }),
    ).toBe(false)
    expect(emptyMock.calls).toEqual([])

    const dotMock = makeMockCanvasContext()
    expect(
      renderStrokePath(dotMock.ctx, {
        id: 'dot',
        color: '#f97316',
        width: 14,
        points: [{ x: 100, y: 200 }],
      }),
    ).toBe(true)
    expect(dotMock.raw.fillStyle).toBe('#f97316')
    expect(dotMock.calls).toEqual([
      { method: 'save', args: [] },
      { method: 'beginPath', args: [] },
      { method: 'arc', args: [100, 200, 7, 0, Math.PI * 2] },
      { method: 'fill', args: [] },
      { method: 'restore', args: [] },
    ])
  })

  it('reproduces identical geometry after clearing and redrawing synthetic strokes', () => {
    const firstPass = makeMockCanvasContext()
    const secondPass = makeMockCanvasContext()
    const stage = { width: 1000, height: 500 }

    renderArtworkStrokes(firstPass.ctx, SYNTHETIC_TEST_STROKES, stage)
    renderArtworkStrokes(secondPass.ctx, [], stage)
    renderArtworkStrokes(secondPass.ctx, SYNTHETIC_TEST_STROKES, stage)

    expect(firstPass.calls[0]).toEqual({ method: 'clearRect', args: [0, 0, 1000, 500] })
    const secondRedrawCalls = secondPass.calls.slice(1)
    expect(secondRedrawCalls).toEqual(firstPass.calls)
  })
})
