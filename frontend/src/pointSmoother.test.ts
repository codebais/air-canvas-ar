import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MIN_POINT_DISTANCE,
  DEFAULT_SMOOTHING_WINDOW,
  MAX_MIN_POINT_DISTANCE,
  MAX_SMOOTHING_WINDOW,
  MIN_SMOOTHING_WINDOW,
  clampMinPointDistance,
  clampSmoothingWindow,
  createPointRingSmoother,
  createStrokeSampler,
} from './pointSmoother'

describe('smoothing parameter clamping', () => {
  it('clamps window size and falls back cleanly on invalid numbers', () => {
    expect(clampSmoothingWindow(3.6)).toBe(4)
    expect(clampSmoothingWindow(0)).toBe(MIN_SMOOTHING_WINDOW)
    expect(clampSmoothingWindow(99)).toBe(MAX_SMOOTHING_WINDOW)
    expect(clampSmoothingWindow(Number.NaN)).toBe(DEFAULT_SMOOTHING_WINDOW)
    expect(clampSmoothingWindow(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_SMOOTHING_WINDOW,
    )
  })

  it('clamps minimum point distance and rejects negative or non-finite inputs', () => {
    expect(clampMinPointDistance(0)).toBe(0)
    expect(clampMinPointDistance(0.02)).toBe(0.02)
    expect(clampMinPointDistance(0.8)).toBe(MAX_MIN_POINT_DISTANCE)
    expect(clampMinPointDistance(-0.01)).toBe(DEFAULT_MIN_POINT_DISTANCE)
    expect(clampMinPointDistance(Number.NaN)).toBe(DEFAULT_MIN_POINT_DISTANCE)
  })
})

describe('createPointRingSmoother', () => {
  it('matches the naive O(k) sliding average while keeping a bounded fixed buffer', () => {
    const windowSize = 4
    const smoother = createPointRingSmoother(windowSize)
    const rawTrace = Array.from({ length: 100 }, (_, i) => ({
      x: i * 0.01,
      y: Math.sin(i * 0.3) * 0.2 + 0.5,
    }))

    for (let i = 0; i < rawTrace.length; i += 1) {
      const smoothed = smoother.push(rawTrace[i])
      expect(smoothed).not.toBeNull()

      const start = Math.max(0, i - windowSize + 1)
      const slice = rawTrace.slice(start, i + 1)
      const expectedX = slice.reduce((sum, p) => sum + p.x, 0) / slice.length
      const expectedY = slice.reduce((sum, p) => sum + p.y, 0) / slice.length

      expect(smoothed!.x).toBeCloseTo(expectedX, 10)
      expect(smoothed!.y).toBeCloseTo(expectedY, 10)

      const stats = smoother.getBufferStats()
      expect(stats.capacity).toBe(windowSize)
      expect(stats.count).toBe(Math.min(i + 1, windowSize))
      expect(stats.writeIndex).toBe((i + 1) % windowSize)
    }

    expect(smoother.getBufferStats()).toEqual({
      capacity: 4,
      count: 4,
      writeIndex: 0,
    })
  })

  it('passes points straight through when window size is 1', () => {
    const rawSmoother = createPointRingSmoother(1)
    expect(rawSmoother.push({ x: 0.12, y: 0.34 })).toEqual({ x: 0.12, y: 0.34 })
    expect(rawSmoother.push({ x: 0.89, y: 0.21 })).toEqual({ x: 0.89, y: 0.21 })
    expect(rawSmoother.getBufferStats()).toEqual({
      capacity: 1,
      count: 1,
      writeIndex: 0,
    })
  })

  it('ignores non-finite points without corrupting buffer state or rolling sum', () => {
    const smoother = createPointRingSmoother(3)
    expect(smoother.push({ x: 0.2, y: 0.4 })).toEqual({ x: 0.2, y: 0.4 })
    expect(smoother.push({ x: Number.NaN, y: 0.5 })).toBeNull()
    expect(smoother.push({ x: 0.4, y: Number.POSITIVE_INFINITY })).toBeNull()

    expect(smoother.getBufferStats()).toEqual({
      capacity: 3,
      count: 1,
      writeIndex: 1,
    })

    const next = smoother.push({ x: 0.4, y: 0.8 })
    expect(next!.x).toBeCloseTo(0.3, 10)
    expect(next!.y).toBeCloseTo(0.6, 10)
  })

  it('clears buffer counts, write index, and prior average on reset', () => {
    const smoother = createPointRingSmoother(3)
    smoother.push({ x: 0.1, y: 0.1 })
    smoother.push({ x: 0.2, y: 0.2 })

    smoother.reset()
    expect(smoother.getBufferStats()).toEqual({
      capacity: 3,
      count: 0,
      writeIndex: 0,
    })

    expect(smoother.push({ x: 0.9, y: 0.8 })).toEqual({ x: 0.9, y: 0.8 })
  })
})

describe('createStrokeSampler', () => {
  it('drops points closer than minDistance and accepts points once movement exceeds it', () => {
    const sampler = createStrokeSampler({ windowSize: 1, minDistance: 0.05 })

    // First finite point is always kept.
    expect(sampler.push({ x: 0.2, y: 0.2 })).toEqual({ x: 0.2, y: 0.2 })

    // Tiny movement (< 0.05) is filtered out.
    expect(sampler.push({ x: 0.22, y: 0.21 })).toBeNull()
    expect(sampler.push({ x: 0.23, y: 0.22 })).toBeNull()

    // Larger step from last accepted (0.2, 0.2) passes threshold.
    expect(sampler.push({ x: 0.26, y: 0.2 })).toEqual({ x: 0.26, y: 0.2 })
  })

  it('demonstrates the jitter reduction vs step-response lag trade-off', () => {
    const rawSampler = createStrokeSampler({ windowSize: 1, minDistance: 0 })
    const smoothSampler = createStrokeSampler({ windowSize: 4, minDistance: 0 })

    // 1) Alternating vertical jitter while moving steadily along X
    const jitteryTrace = Array.from({ length: 12 }, (_, i) => ({
      x: i * 0.05,
      y: 0.5 + (i % 2 === 0 ? 0.04 : -0.04),
    }))

    const rawYs = jitteryTrace.map((p) => rawSampler.push(p)!.y)
    const smoothYs = jitteryTrace.map((p) => smoothSampler.push(p)!.y)

    const rawSpread = Math.max(...rawYs.slice(3)) - Math.min(...rawYs.slice(3))
    const smoothSpread =
      Math.max(...smoothYs.slice(3)) - Math.min(...smoothYs.slice(3))

    expect(smoothSpread).toBeLessThan(rawSpread)

    // 2) Sudden step jump shows zero lag for raw vs gradual catch-up for smoothed
    rawSampler.reset()
    smoothSampler.reset()

    rawSampler.push({ x: 0, y: 0 })
    smoothSampler.push({ x: 0, y: 0 })

    const rawAfterJump = rawSampler.push({ x: 1, y: 0 })!
    const smoothAfterJump1 = smoothSampler.push({ x: 1, y: 0 })!
    const smoothAfterJump2 = smoothSampler.push({ x: 1, y: 0 })!

    expect(rawAfterJump.x).toBe(1)
    expect(smoothAfterJump1.x).toBeCloseTo(0.5, 10)
    expect(smoothAfterJump2.x).toBeCloseTo(2 / 3, 10)
  })

  it('resets rolling history cleanly when reconfigured', () => {
    const sampler = createStrokeSampler({ windowSize: 4, minDistance: 0.01 })
    sampler.push({ x: 0.1, y: 0.1 })
    sampler.push({ x: 0.2, y: 0.1 })

    sampler.reconfigure({ windowSize: 2, minDistance: 0 })
    expect(sampler.getConfig()).toEqual({ windowSize: 2, minDistance: 0 })
    expect(sampler.getBufferStats()).toEqual({
      capacity: 2,
      count: 0,
      writeIndex: 0,
    })

    // First point after reconfigure starts cleanly without previous (0.1, 0.1) bias.
    expect(sampler.push({ x: 0.9, y: 0.9 })).toEqual({ x: 0.9, y: 0.9 })
  })
})
