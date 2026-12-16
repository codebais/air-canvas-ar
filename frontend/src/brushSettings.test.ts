import { describe, expect, it } from 'vitest'
import {
  BRUSH_COLOR_PRESETS,
  DEFAULT_BRUSH_COLOR,
  DEFAULT_BRUSH_WIDTH,
  MAX_BRUSH_WIDTH,
  MIN_BRUSH_WIDTH,
  clampBrushWidth,
  freezeBrushStyle,
  getBrushColorLabel,
  normalizeBrushColor,
} from './brushSettings'
import { createStrokeSession } from './strokeModel'

describe('brush settings helpers', () => {
  it('normalizes valid 6-digit hex colors and falls back safely', () => {
    expect(normalizeBrushColor(' #3B82F6 ')).toBe('#3b82f6')
    expect(normalizeBrushColor('teal')).toBe(DEFAULT_BRUSH_COLOR)
    expect(normalizeBrushColor('')).toBe(DEFAULT_BRUSH_COLOR)
  })

  it('clamps brush width within safe bounds', () => {
    expect(clampBrushWidth(14.4)).toBe(14)
    expect(clampBrushWidth(1)).toBe(MIN_BRUSH_WIDTH)
    expect(clampBrushWidth(80)).toBe(MAX_BRUSH_WIDTH)
    expect(clampBrushWidth(Number.NaN)).toBe(DEFAULT_BRUSH_WIDTH)
    expect(clampBrushWidth(-5)).toBe(DEFAULT_BRUSH_WIDTH)
  })

  it('resolves readable labels for preset colors and hex codes for custom colors', () => {
    expect(getBrushColorLabel(BRUSH_COLOR_PRESETS[2].value)).toBe('Blue')
    expect(getBrushColorLabel('#ABCDEF')).toBe('#abcdef')
  })

  it('freezes an independent brush snapshot per stroke so later UI changes never mutate earlier strokes', () => {
    const session = createStrokeSession()
    const currentBrush = { color: '#3b82f6', width: 14 }

    // Start stroke 1 with Blue 14px
    session.beginStroke(freezeBrushStyle(currentBrush))
    session.appendPoint({ x: 0.2, y: 0.2 })
    session.appendPoint({ x: 0.4, y: 0.4 })

    // Change brush controls mid-stroke before finalizing stroke 1
    currentBrush.color = '#f97316'
    currentBrush.width = 6

    const first = session.finalizeStroke()
    expect(first?.color).toBe('#3b82f6')
    expect(first?.width).toBe(14)

    // Start stroke 2 with the updated Orange 6px brush
    session.beginStroke(freezeBrushStyle(currentBrush))
    session.appendPoint({ x: 0.6, y: 0.6 })
    const second = session.finalizeStroke()

    expect(second?.color).toBe('#f97316')
    expect(second?.width).toBe(6)

    // Completed stroke 1 remains unchanged
    const completed = session.getCompletedStrokes()
    expect(completed[0].color).toBe('#3b82f6')
    expect(completed[0].width).toBe(14)
    expect(completed[1].color).toBe('#f97316')
    expect(completed[1].width).toBe(6)
  })
})
