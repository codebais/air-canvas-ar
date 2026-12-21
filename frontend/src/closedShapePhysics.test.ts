import { describe, expect, it, vi } from 'vitest'
import {
  analyzeClosedStrokeShape,
  computeClosureTolerancePx,
  computePolygonSignedArea,
  createNormalizedStrokePhysicsBody,
  createStrokePhysicsBody,
  isPolygonConvex,
} from './closedShapePhysics'
import { createStagePhysicsWorld } from './stagePhysics'

describe('polygon winding, area, and closure detection', () => {
  it('computes signed area and CW vs CCW winding via the shoelace formula', () => {
    const cwTriangle = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 150, y: 200 },
    ]
    const ccwTriangle = [
      { x: 100, y: 100 },
      { x: 150, y: 200 },
      { x: 200, y: 100 },
    ]

    expect(computePolygonSignedArea(cwTriangle)).toBe(5000)
    expect(computePolygonSignedArea(ccwTriangle)).toBe(-5000)
    expect(isPolygonConvex(cwTriangle)).toBe(true)
    expect(isPolygonConvex(ccwTriangle)).toBe(true)
  })

  it('detects closed convex triangles and boxes within closure tolerance', () => {
    const triangleWithCloseGap = [
      { x: 120, y: 60 },
      { x: 240, y: 60 },
      { x: 180, y: 180 },
      { x: 126, y: 68 }, // within default closure tolerance (24px)
    ]

    const analysis = analyzeClosedStrokeShape(triangleWithCloseGap, 10)
    expect(analysis.isClosed).toBe(true)
    expect(analysis.classification).toBe('convex-polygon')
    expect(analysis.winding).toBe('cw')
    expect(analysis.absArea).toBe(7200)
    expect(analysis.ring).toHaveLength(3)

    expect(computeClosureTolerancePx(10)).toBe(24)
    expect(computeClosureTolerancePx(20)).toBe(40)
  })
})

describe('createStrokePhysicsBody & closed polygon behavior', () => {
  it('builds a polygon body via Matter.Bodies.fromVertices for a closed triangle without warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = createStrokePhysicsBody({
        id: 'tri-1',
        color: '#3b82f6',
        width: 10,
        points: [
          { x: 100, y: 50 },
          { x: 220, y: 50 },
          { x: 160, y: 170 },
          { x: 102, y: 52 },
        ],
      })

      expect(result).not.toBeNull()
      expect(result?.kind).toBe('polygon')
      if (!result || result.kind !== 'polygon') return

      expect(result.analysis.classification).toBe('convex-polygon')
      expect(result.localVertices).toHaveLength(3)
      // Centroid aligns to the triangle's true center of mass
      expect(result.body.position.x).toBeCloseTo(160, 0)
      expect(result.body.position.y).toBeCloseTo(90, 0)
      expect(result.body.mass).toBeGreaterThan(0)
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('documents concave closed loops cleanly and falls back to a compound stroke without poly-decomp', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // Hollow C-shaped concave loop
      const concaveLoop = {
        id: 'concave-c',
        color: '#ec4899',
        width: 12,
        points: [
          { x: 100, y: 100 },
          { x: 220, y: 100 },
          { x: 220, y: 140 },
          { x: 140, y: 140 },
          { x: 140, y: 200 },
          { x: 220, y: 200 },
          { x: 220, y: 240 },
          { x: 100, y: 240 },
          { x: 100, y: 100 },
        ],
      }

      const result = createStrokePhysicsBody(concaveLoop)
      expect(result).not.toBeNull()
      expect(result?.analysis.isClosed).toBe(true)
      expect(result?.analysis.isConvex).toBe(false)
      expect(result?.analysis.classification).toBe('concave-fallback')
      expect(result?.kind).toBe('compound')
      // Because concave polygons fall back cleanly before calling fromVertices, Matter emits zero warnings
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('spawns normalized closed triangles in stage physics and drops them onto the floor', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    const triangle = {
      id: 'stage-tri',
      color: '#14b8a6',
      width: 10,
      points: [
        { x: 0.4, y: 0.1 },
        { x: 0.6, y: 0.1 },
        { x: 0.5, y: 0.3 },
        { x: 0.4, y: 0.1 },
      ],
    }

    const bodySnapshot = world.spawnStrokeBody(triangle)
    expect(bodySnapshot).not.toBeNull()
    expect(bodySnapshot?.kind).toBe('polygon')
    expect(bodySnapshot?.shapeClassification).toBe('convex-polygon')
    expect(bodySnapshot?.localVertices).toHaveLength(3)

    const directNormalized = createNormalizedStrokePhysicsBody(triangle, {
      width: 800,
      height: 450,
    })
    expect(directNormalized?.kind).toBe('polygon')

    let timeMs = 0
    world.stepAtTimestamp(timeMs)
    for (let i = 0; i < 60; i += 1) {
      timeMs += 17
      world.stepAtTimestamp(timeMs)
    }

    const fallen = world
      .getRenderBodies()
      .find((b) => b.kind === 'polygon')!
    expect(fallen.y).toBeGreaterThan(bodySnapshot!.y + 20)
    expect(fallen.y).toBeLessThan(450)
    expect(Number.isFinite(fallen.angle)).toBe(true)

    world.dispose()
  })
})
