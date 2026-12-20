import { describe, expect, it } from 'vitest'
import {
  MAX_SIMPLIFY_INPUT_POINTS,
  MAX_SIMPLIFY_TOLERANCE_PX,
  MIN_SIMPLIFY_TOLERANCE_PX,
  computeBrushSimplificationTolerance,
  pointToSegmentDistance,
  simplifyPolylineRdp,
} from './pathSimplifier'
import type { Point2D } from './videoGeometry'

function maxDeviationFromPolyline(
  original: readonly Point2D[],
  simplified: readonly Point2D[],
): number {
  let worst = 0
  for (const point of original) {
    let minPointDist = Number.POSITIVE_INFINITY
    for (let i = 0; i < simplified.length - 1; i += 1) {
      const dist = pointToSegmentDistance(point, simplified[i], simplified[i + 1])
      if (dist < minPointDist) {
        minPointDist = dist
      }
    }
    if (minPointDist > worst) {
      worst = minPointDist
    }
  }
  return worst
}

describe('pointToSegmentDistance', () => {
  it('measures perpendicular distance inside the segment and endpoint distance outside it', () => {
    // Orthogonal projection lands on segment
    expect(pointToSegmentDistance({ x: 50, y: 30 }, { x: 0, y: 0 }, { x: 100, y: 0 })).toBe(30)

    // Beyond segment end (clamped t = 1 -> distance to (100, 0), not perpendicular line distance 40)
    expect(
      pointToSegmentDistance({ x: 130, y: 40 }, { x: 0, y: 0 }, { x: 100, y: 0 }),
    ).toBeCloseTo(50, 10)

    // Degenerate zero-length segment falls back to Euclidean point distance
    expect(
      pointToSegmentDistance({ x: 13, y: 14 }, { x: 10, y: 10 }, { x: 10, y: 10 }),
    ).toBeCloseTo(5, 10)

    // Non-finite input produces NaN safely
    expect(
      pointToSegmentDistance(
        { x: Number.NaN, y: 10 },
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ),
    ).toBeNaN()
  })
})

describe('computeBrushSimplificationTolerance', () => {
  it('scales tolerance with brush width inside clamped min/max bounds', () => {
    expect(computeBrushSimplificationTolerance(2)).toBe(MIN_SIMPLIFY_TOLERANCE_PX)
    expect(computeBrushSimplificationTolerance(12)).toBeCloseTo(3, 10)
    expect(computeBrushSimplificationTolerance(24)).toBeCloseTo(6, 10)
    expect(computeBrushSimplificationTolerance(64)).toBe(MAX_SIMPLIFY_TOLERANCE_PX)
    expect(computeBrushSimplificationTolerance(12, -1)).toBeCloseTo(3, 10)
  })
})

describe('simplifyPolylineRdp accuracy and vertex reduction', () => {
  it('reduces dense collinear straight fixture points down to exact endpoints', () => {
    const straightPoints = Array.from({ length: 50 }, (_, i) => ({
      x: 20 + i * 10,
      y: 100 + (i % 2 === 0 ? 0.4 : -0.4),
    }))

    const result = simplifyPolylineRdp(straightPoints, { brushWidth: 10 })

    expect(result.beforeCount).toBe(50)
    expect(result.afterCount).toBe(2)
    expect(result.removedCount).toBe(48)
    expect(result.reductionPercent).toBe(96)
    expect(result.wasInputBounded).toBe(false)
    expect(result.points).toEqual([straightPoints[0], straightPoints[49]])
  })

  it('retains corners on bent fixture paths while removing redundant collinear points', () => {
    // 3 legs forming a Z/zigzag with 10 intermediate points per leg
    const corners: Point2D[] = [
      { x: 50, y: 50 },
      { x: 250, y: 50 },
      { x: 100, y: 200 },
      { x: 300, y: 200 },
    ]

    const denseBent: Point2D[] = []
    for (let leg = 0; leg < corners.length - 1; leg += 1) {
      const a = corners[leg]
      const b = corners[leg + 1]
      const steps = 10
      for (let s = 0; s < steps; s += 1) {
        const t = s / steps
        denseBent.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        })
      }
    }
    denseBent.push({ ...corners[corners.length - 1] })

    const result = simplifyPolylineRdp(denseBent, { brushWidth: 10 })

    expect(result.beforeCount).toBe(31)
    expect(result.afterCount).toBe(4)
    expect(result.points).toEqual(corners)
    expect(result.reductionPercent).toBeGreaterThan(85)
  })

  it('guarantees simplified curved paths never exceed the chosen tolerance', () => {
    const curve = Array.from({ length: 120 }, (_, i) => ({
      x: 40 + i * 5,
      y: 200 + Math.sin(i * 0.15) * 60,
    }))

    const tight = simplifyPolylineRdp(curve, { tolerancePx: 2 })
    const loose = simplifyPolylineRdp(curve, { tolerancePx: 10 })

    expect(tight.afterCount).toBeLessThan(curve.length)
    expect(loose.afterCount).toBeLessThan(tight.afterCount)
    expect(tight.points[0]).toEqual(curve[0])
    expect(tight.points[tight.points.length - 1]).toEqual(curve[curve.length - 1])

    // Accuracy guarantee: every dropped vertex lies within tolerancePx of the output polyline
    expect(maxDeviationFromPolyline(curve, tight.points)).toBeLessThanOrEqual(2.0001)
    expect(maxDeviationFromPolyline(curve, loose.points)).toBeLessThanOrEqual(10.0001)
  })

  it('tunes detail retention according to brush width', () => {
    // Main peak (100, 200) plus ~3.54px off-axis wobbles along each diagonal leg
    const path: Point2D[] = [
      { x: 0, y: 100 },
      { x: 50, y: 145 },
      { x: 100, y: 200 },
      { x: 150, y: 155 },
      { x: 200, y: 100 },
    ]

    const thinBrush = simplifyPolylineRdp(path, { brushWidth: 4 }) // tolerance 1.5px
    const thickBrush = simplifyPolylineRdp(path, { brushWidth: 32 }) // tolerance 8px

    expect(thinBrush.afterCount).toBe(path.length)
    expect(thickBrush.afterCount).toBe(3)
    expect(thickBrush.points).toEqual([
      { x: 0, y: 100 },
      { x: 100, y: 200 },
      { x: 200, y: 100 },
    ])
  })

  it('bounds very large input polylines at MAX_SIMPLIFY_INPUT_POINTS while preserving endpoints', () => {
    // Smooth asymmetric curve (> MAX_SIMPLIFY_INPUT_POINTS) representing worst-case recursion shape
    const hugeCurve = Array.from({ length: 1500 }, (_, i) => ({
      x: i,
      y: Math.pow(i / 1500, 2) * 300,
    }))

    const result = simplifyPolylineRdp(hugeCurve, { tolerancePx: 2 })

    expect(result.beforeCount).toBe(1500)
    expect(result.wasInputBounded).toBe(true)
    expect(result.boundedInputCount).toBe(MAX_SIMPLIFY_INPUT_POINTS)
    expect(result.afterCount).toBeLessThan(MAX_SIMPLIFY_INPUT_POINTS)
    expect(result.points[0]).toEqual(hugeCurve[0])
    expect(result.points[result.points.length - 1]).toEqual(
      hugeCurve[hugeCurve.length - 1],
    )
  })

  it('handles empty, tiny, and non-finite inputs cleanly', () => {
    expect(simplifyPolylineRdp([])).toMatchObject({
      points: [],
      beforeCount: 0,
      afterCount: 0,
      removedCount: 0,
      reductionPercent: 0,
      wasInputBounded: false,
    })

    const twoWithNan = simplifyPolylineRdp([
      { x: 10, y: 20 },
      { x: Number.NaN, y: 50 },
      { x: 80, y: 20 },
    ])
    expect(twoWithNan.beforeCount).toBe(2)
    expect(twoWithNan.afterCount).toBe(2)
    expect(twoWithNan.points).toEqual([
      { x: 10, y: 20 },
      { x: 80, y: 20 },
    ])
  })
})
