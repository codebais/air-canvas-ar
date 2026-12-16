import { describe, expect, it } from 'vitest'
import {
  appendPointToBuffer,
  createStrokeSession,
  finalizeActiveStroke,
  startActiveStroke,
} from './strokeModel'

describe('active stroke buffer helpers', () => {
  it('discards null or empty strokes on finalize', () => {
    expect(finalizeActiveStroke(null)).toBeNull()

    const emptyBuffer = startActiveStroke('stroke-1')
    expect(finalizeActiveStroke(emptyBuffer)).toBeNull()
  })

  it('clones points on append so caller mutations cannot corrupt the buffer', () => {
    const buffer = startActiveStroke('stroke-1')
    const callerPoint = { x: 0.2, y: 0.4 }

    expect(appendPointToBuffer(null, callerPoint)).toBe(false)
    expect(appendPointToBuffer(buffer, { x: Number.NaN, y: 0.5 })).toBe(false)
    expect(appendPointToBuffer(buffer, callerPoint)).toBe(true)

    callerPoint.x = 0.99
    callerPoint.y = 0.99

    expect(buffer.points).toEqual([{ x: 0.2, y: 0.4 }])
  })

  it('returns an independent finalized stroke that does not share mutable arrays', () => {
    const buffer = startActiveStroke('stroke-1', { color: '#14b8a6', width: 10 })
    appendPointToBuffer(buffer, { x: 0.1, y: 0.2 })
    appendPointToBuffer(buffer, { x: 0.3, y: 0.4 })

    const finalized = finalizeActiveStroke(buffer)
    expect(finalized).not.toBeNull()
    if (!finalized) return

    // Mutate original buffer after finalization
    buffer.points[0].x = 0.99
    buffer.points.push({ x: 0.8, y: 0.8 })

    expect(finalized.points).toEqual([
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.4 },
    ])
    expect(finalized.points).not.toBe(buffer.points)
  })
})

describe('createStrokeSession', () => {
  it('separates active strokes from completed strokes and discards empty ones', () => {
    const session = createStrokeSession()

    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toEqual([])

    // Empty stroke should be discarded
    session.beginStroke({ color: '#14b8a6', width: 10 })
    expect(session.finalizeStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toEqual([])

    // Stroke 1 active -> drawable includes it, completed does not yet
    session.beginStroke({ color: '#14b8a6', width: 10 })
    session.appendPoint({ x: 0.2, y: 0.3 })
    session.appendPoint({ x: 0.4, y: 0.5 })

    expect(session.getCompletedStrokes()).toEqual([])
    expect(session.getAllDrawableStrokes()).toHaveLength(1)

    const first = session.finalizeStroke()
    expect(first).not.toBeNull()
    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toHaveLength(1)

    // Stroke 2 does not alter Stroke 1
    session.beginStroke({ color: '#f97316', width: 6 })
    session.appendPoint({ x: 0.7, y: 0.8 })
    const second = session.finalizeStroke()

    expect(session.getCompletedStrokes()).toEqual([first, second])
    expect(first?.points).toEqual([
      { x: 0.2, y: 0.3 },
      { x: 0.4, y: 0.5 },
    ])
    expect(second?.points).toEqual([{ x: 0.7, y: 0.8 }])
  })

  it('auto-finalizes a non-empty active stroke when beginning a new stroke and clears cleanly', () => {
    const session = createStrokeSession()

    session.beginStroke()
    session.appendPoint({ x: 0.1, y: 0.1 })

    session.beginStroke()
    expect(session.getCompletedStrokes()).toHaveLength(1)

    session.appendPoint({ x: 0.6, y: 0.6 })
    expect(session.getAllDrawableStrokes()).toHaveLength(2)

    const summary = session.clearAll()
    expect(summary).toEqual({
      clearedCompletedCount: 1,
      hadActiveStroke: true,
    })
    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toEqual([])
    expect(session.getAllDrawableStrokes()).toEqual([])

    // Stroke numbering resets cleanly after clearing, and clearing empty canvas is safe.
    const restarted = session.beginStroke({ color: '#3b82f6', width: 12 })
    expect(restarted.id).toBe('stroke-1')
    expect(session.finalizeStroke()).toBeNull()
    expect(session.clearAll()).toEqual({
      clearedCompletedCount: 0,
      hadActiveStroke: false,
    })
  })
})
