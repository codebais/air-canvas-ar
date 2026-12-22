import { describe, expect, it, vi } from 'vitest'
import {
  MAX_POLYGON_VERTICES,
  analyzeClosedStrokeShape,
  computeClosureTolerancePx,
  computePolygonSignedArea,
  createNormalizedStrokePhysicsBody,
  createStrokePhysicsBody,
  hasPolygonSelfIntersection,
  isPolygonConvex,
} from './closedShapePhysics'
import { createStagePhysicsWorld, renderPhysicsBodies } from './stagePhysics'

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

describe('invalid, self-intersecting, and complex shape fallbacks', () => {
  it('detects bowtie / figure-8 self-intersections and falls back safely without crashing', () => {
    const bowtie = [
      { x: 100, y: 100 },
      { x: 220, y: 220 },
      { x: 220, y: 100 },
      { x: 100, y: 220 },
      { x: 100, y: 100 },
    ]

    expect(hasPolygonSelfIntersection(bowtie.slice(0, 4))).toBe(true)

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const world = createStagePhysicsWorld({ width: 800, height: 450 })
      const built = createStrokePhysicsBody({
        id: 'figure-8',
        color: '#f97316',
        width: 10,
        points: bowtie,
      })

      expect(built).not.toBeNull()
      expect(built?.analysis.classification).toBe('self-intersecting-fallback')
      expect(built?.analysis.hasSelfIntersection).toBe(true)
      expect(built?.kind).toBe('compound')

      const worldBody = world.spawnStrokeBody({
        id: 'figure-8-norm',
        color: '#f97316',
        width: 10,
        points: bowtie.map((p) => ({ x: p.x / 800, y: p.y / 450 })),
      })
      expect(worldBody?.kind).toBe('compound')

      // Stepping Matter engine with fallback bowtie never throws or produces NaNs
      world.stepAtTimestamp(0)
      world.stepAtTimestamp(17)
      world.stepAtTimestamp(34)

      const stepped = world
        .getRenderBodies()
        .find((body) => body.kind === 'compound')!
      expect(Number.isFinite(stepped.x)).toBe(true)
      expect(Number.isFinite(stepped.y)).toBe(true)
      expect(warnSpy).not.toHaveBeenCalled()
      world.dispose()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('falls back to compound body for open strokes and never crashes engine', () => {
    const openZigzag = createStrokePhysicsBody({
      id: 'open-zigzag',
      color: '#14b8a6',
      width: 12,
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 180 },
        { x: 300, y: 100 },
      ],
    })

    expect(openZigzag).not.toBeNull()
    expect(openZigzag?.analysis.isClosed).toBe(false)
    expect(openZigzag?.analysis.classification).toBe('open-stroke')
    expect(openZigzag?.kind).toBe('compound')
  })

  it('rejects near-zero-area closed slivers and excessive vertex polygons cleanly', () => {
    // Almost-flat closed triangle (area ~ 50px^2 < 100px^2 minimum)
    const thinSliver = createStrokePhysicsBody({
      id: 'sliver',
      color: '#3b82f6',
      width: 8,
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
        { x: 150, y: 101 },
        { x: 100, y: 100 },
      ],
    })
    expect(thinSliver).not.toBeNull()
    expect(thinSliver?.analysis.classification).toBe('degenerate-fallback')
    expect(thinSliver?.kind).toBe('compound')

    // Convex ring exceeding MAX_POLYGON_VERTICES falls back to compound safely
    const vertexCount = MAX_POLYGON_VERTICES + 8
    const manySidedCircle = Array.from({ length: vertexCount + 1 }, (_, i) => {
      const angle = ((i % vertexCount) / vertexCount) * Math.PI * 2
      return {
        x: 300 + Math.cos(angle) * 120,
        y: 250 + Math.sin(angle) * 120,
      }
    })

    const tooComplex = createStrokePhysicsBody(
      {
        id: 'many-verts',
        color: '#ec4899',
        width: 8,
        points: manySidedCircle,
      },
      { simplificationTolerancePx: 0 },
    )
    expect(tooComplex).not.toBeNull()
    expect(tooComplex?.analysis.classification).toBe('degenerate-fallback')
    expect(tooComplex?.kind).toBe('compound')
  })

  it('handles empty, single-point, zero-length, and NaN loops without crashing', () => {
    expect(
      createStrokePhysicsBody({
        id: 'empty',
        color: '#14b8a6',
        width: 10,
        points: [],
      }),
    ).toBeNull()

    expect(
      createStrokePhysicsBody({
        id: 'single',
        color: '#14b8a6',
        width: 10,
        points: [{ x: 100, y: 100 }],
      }),
    ).toBeNull()

    expect(
      createStrokePhysicsBody({
        id: 'all-nan',
        color: '#14b8a6',
        width: 10,
        points: [
          { x: Number.NaN, y: 100 },
          { x: 200, y: Number.POSITIVE_INFINITY },
          { x: 150, y: Number.NaN },
        ],
      }),
    ).toBeNull()

    expect(
      createNormalizedStrokePhysicsBody(
        {
          id: 'bad-stage',
          color: '#14b8a6',
          width: 10,
          points: [
            { x: 0.2, y: 0.2 },
            { x: 0.8, y: 0.2 },
            { x: 0.5, y: 0.8 },
          ],
        },
        { width: 0, height: 400 },
      ),
    ).toBeNull()
  })

  it('renders polygon physics snapshots with Canvas 2D transforms and closed path calls', () => {
    const calls: string[] = []
    const mockCtx = {
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: (x: number, y: number) => calls.push(`translate:${x},${y}`),
      rotate: (angle: number) => calls.push(`rotate:${angle.toFixed(2)}`),
      beginPath: () => calls.push('beginPath'),
      moveTo: (x: number, y: number) => calls.push(`moveTo:${x},${y}`),
      lineTo: (x: number, y: number) => calls.push(`lineTo:${x},${y}`),
      closePath: () => calls.push('closePath'),
      clip: () => calls.push('clip'),
      fill: () => calls.push('fill'),
      stroke: () => calls.push('stroke'),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D

    renderPhysicsBodies(mockCtx, [
      {
        id: 1,
        label: 'stroke-polygon-tri',
        kind: 'polygon',
        x: 200,
        y: 150,
        angle: 0.25,
        strokeWidth: 8,
        localVertices: [
          { x: -40, y: -30 },
          { x: 40, y: -30 },
          { x: 0, y: 60 },
        ],
        fillColor: '#14b8a6',
        strokeColor: '#14b8a6',
        isStatic: false,
      },
    ])

    expect(calls).toEqual([
      'save',
      'translate:200,150',
      'rotate:0.25',
      'beginPath',
      'moveTo:-40,-30',
      'lineTo:40,-30',
      'lineTo:0,60',
      'closePath',
      'save',
      'fill',
      'restore',
      'save',
      'clip',
      'stroke',
      'restore',
      'restore',
    ])
  })
})
