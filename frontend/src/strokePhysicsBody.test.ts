import { describe, expect, it } from 'vitest'
import {
  MAX_SEGMENTS_PER_COMPOUND,
  MIN_SEGMENT_LENGTH_PX,
  computeSegmentSpec,
  createNormalizedStrokeCompoundBody,
  createOpenStrokeCompoundBody,
  extractValidStrokeSegments,
} from './strokePhysicsBody'
import { DEFAULT_STROKE_COLOR, DEFAULT_STROKE_WIDTH } from './strokeRenderer'
import { createStagePhysicsWorld } from './stagePhysics'

describe('computeSegmentSpec & createOpenStrokeCompoundBody', () => {
  it('computes segment length, midpoint, angle, and clamped thickness accurately', () => {
    const horizontal = computeSegmentSpec({ x: 100, y: 80 }, { x: 200, y: 80 }, 12)
    expect(horizontal).toEqual({
      start: { x: 100, y: 80 },
      end: { x: 200, y: 80 },
      midpoint: { x: 150, y: 80 },
      length: 100,
      thickness: 12,
      angle: 0,
    })

    const vertical = computeSegmentSpec({ x: 200, y: 80 }, { x: 200, y: 180 }, 12)
    expect(vertical?.midpoint).toEqual({ x: 200, y: 130 })
    expect(vertical?.length).toBe(100)
    expect(vertical?.angle).toBeCloseTo(Math.PI / 2, 10)
  })

  it('builds a single rigid compound body with rotated segments, round caps, and metadata for an L-shaped line', () => {
    const lStroke = {
      id: 'stroke-l',
      color: '#3b82f6',
      width: 14,
      points: [
        { x: 200, y: 60 },
        { x: 200, y: 160 },
        { x: 300, y: 160 },
      ],
    }

    const withCaps = createOpenStrokeCompoundBody(lStroke, { includeCaps: true })
    expect(withCaps).not.toBeNull()
    if (!withCaps) return

    expect(withCaps.strokeId).toBe('stroke-l')
    expect(withCaps.color).toBe('#3b82f6')
    expect(withCaps.width).toBe(14)
    expect(withCaps.segments).toHaveLength(2)
    expect(withCaps.capCount).toBe(3)
    expect(withCaps.parts).toHaveLength(5)
    // Matter.Body.parts stores [parentBody, ...subParts]
    expect(withCaps.body.parts).toHaveLength(6)
    expect(Number.isFinite(withCaps.body.position.x)).toBe(true)
    expect(Number.isFinite(withCaps.body.position.y)).toBe(true)
    expect(withCaps.body.mass).toBeGreaterThan(0)

    const withoutCaps = createOpenStrokeCompoundBody(lStroke, { includeCaps: false })
    expect(withoutCaps?.capCount).toBe(0)
    expect(withoutCaps?.parts).toHaveLength(2)
    expect(withoutCaps?.parts.every((part) => part.kind === 'rectangle')).toBe(true)
  })

  it('drops an L-shaped polyline as one cohesive rigid body in stage physics', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    const normalizedL = {
      id: 'l-normalized',
      color: '#ec4899',
      width: 16,
      points: [
        { x: 0.4, y: 0.15 },
        { x: 0.4, y: 0.35 },
        { x: 0.55, y: 0.35 },
      ],
    }

    const spawned = world.spawnStrokeBody(normalizedL)
    expect(spawned).not.toBeNull()
    expect(spawned?.kind).toBe('compound')
    expect(spawned?.fillColor).toBe('#ec4899')
    // Must spawn as ONE dynamic rigid body, not separate pieces
    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)

    const initialParts = spawned!.parts!
    const initialDistanceBetweenSegments = Math.hypot(
      initialParts[1].x - initialParts[0].x,
      initialParts[1].y - initialParts[0].y,
    )

    let timeMs = 0
    world.stepAtTimestamp(timeMs)
    for (let i = 0; i < 90; i += 1) {
      timeMs += 17
      world.stepAtTimestamp(timeMs)
    }

    const afterFall = world
      .getRenderBodies()
      .find((body) => body.kind === 'compound')!

    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)
    expect(afterFall.y).toBeGreaterThan(spawned!.y + 40)
    expect(Number.isFinite(afterFall.x)).toBe(true)
    expect(Number.isFinite(afterFall.y)).toBe(true)
    expect(Number.isFinite(afterFall.angle)).toBe(true)

    // Rigid distance between the two L-arms remains fixed as the compound falls & rotates
    const finalParts = afterFall.parts!
    const finalDistanceBetweenSegments = Math.hypot(
      finalParts[1].x - finalParts[0].x,
      finalParts[1].y - finalParts[0].y,
    )
    expect(finalDistanceBetweenSegments).toBeCloseTo(
      initialDistanceBetweenSegments,
      5,
    )

    world.dispose()
  })

  it('updates every compound sub-part angle and keeps segment endpoints glued to caps after rotation', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    // Drop a ball first to create an uneven bump on the floor so the L-shape tilts as it lands
    world.spawnBall({ position: { x: 350, y: 405 }, radius: 22 })

    const normalizedL = {
      id: 'tilting-l',
      color: '#14b8a6',
      width: 14,
      points: [
        { x: 0.35, y: 0.12 },
        { x: 0.35, y: 0.3 },
        { x: 0.55, y: 0.3 },
      ],
    }

    const spawned = world.spawnStrokeBody(normalizedL)!
    const initialLeg0 = spawned.parts![0]
    const initialLeg1 = spawned.parts![1]

    let t = 0
    world.stepAtTimestamp(t)
    for (let i = 0; i < 80; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const tilted = world
      .getRenderBodies()
      .find((body) => body.sourceStrokeId === 'tilting-l')!

    expect(Math.abs(tilted.angle)).toBeGreaterThan(0.15)

    // parts[0], parts[1] are the 2 rectangle legs; parts[2..4] are [startCap, cornerCap, endCap]
    const leg0 = tilted.parts![0]
    const leg1 = tilted.parts![1]
    const cornerCap = tilted.parts![3]

    // Sub-part angle must track body.angle instead of staying frozen at initial angle
    const wrap = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad))
    expect(wrap(leg0.angle - initialLeg0.angle - tilted.angle)).toBeCloseTo(0, 4)
    expect(wrap(leg1.angle - initialLeg1.angle - tilted.angle)).toBeCloseTo(0, 4)

    // Endpoint of leg0 and startpoint of leg1 must remain glued to cornerCap without stair-step gaps
    const leg0End = {
      x: leg0.x + Math.cos(leg0.angle) * (leg0.width! / 2),
      y: leg0.y + Math.sin(leg0.angle) * (leg0.width! / 2),
    }
    const leg1Start = {
      x: leg1.x - Math.cos(leg1.angle) * (leg1.width! / 2),
      y: leg1.y - Math.sin(leg1.angle) * (leg1.width! / 2),
    }
    expect(Math.hypot(leg0End.x - cornerCap.x, leg0End.y - cornerCap.y)).toBeLessThan(0.5)
    expect(Math.hypot(leg1Start.x - cornerCap.x, leg1Start.y - cornerCap.y)).toBeLessThan(0.5)

    world.dispose()
  })

  it('scales normalized strokes cleanly before creating compound bodies', () => {
    const normalized = {
      id: 'scaled-line',
      color: '#14b8a6',
      width: 10,
      points: [
        { x: 0.25, y: 0.25 },
        { x: 0.75, y: 0.25 },
      ],
    }

    const compound = createNormalizedStrokeCompoundBody(normalized, {
      width: 800,
      height: 400,
    })
    expect(compound).not.toBeNull()
    expect(compound?.segments[0].length).toBe(400)
    expect(compound?.segments[0].midpoint).toEqual({ x: 400, y: 100 })
  })

  it('simplifies dense near-collinear points before building compound segments', () => {
    const densePoints = Array.from({ length: 41 }, (_, i) => ({
      x: 50 + i * 10,
      y: 120 + (i % 2 === 0 ? 0.5 : -0.5),
    }))

    const simplifiedCompound = createOpenStrokeCompoundBody({
      id: 'dense-line',
      color: '#14b8a6',
      width: 10,
      points: densePoints,
    })

    expect(simplifiedCompound).not.toBeNull()
    expect(simplifiedCompound?.rawVertexCount).toBe(41)
    expect(simplifiedCompound?.simplifiedVertexCount).toBe(2)
    expect(simplifiedCompound?.segments).toHaveLength(1)
    expect(simplifiedCompound?.segments[0].start).toEqual({ x: 50, y: 120.5 })
    expect(simplifiedCompound?.segments[0].end).toEqual({ x: 450, y: 120.5 })
  })
})

describe('degenerate segment handling', () => {
  it('returns null for zero-length, sub-threshold, empty, or single-point paths', () => {
    expect(computeSegmentSpec({ x: 50, y: 50 }, { x: 50, y: 50 }, 10)).toBeNull()
    expect(computeSegmentSpec({ x: 50, y: 50 }, { x: 50.4, y: 50.4 }, 10)).toBeNull()

    // Even if caller passes 0 or negative threshold, minimum length guard prevents zero-length parts
    expect(
      computeSegmentSpec({ x: 50, y: 50 }, { x: 50.2, y: 50 }, 10, 0),
    ).toBeNull()
    expect(
      computeSegmentSpec({ x: 50, y: 50 }, { x: 50.2, y: 50 }, 10, -5),
    ).toBeNull()

    expect(
      createOpenStrokeCompoundBody({
        id: 'empty',
        color: '#14b8a6',
        width: 10,
        points: [],
      }),
    ).toBeNull()

    expect(
      createOpenStrokeCompoundBody({
        id: 'single-dot',
        color: '#14b8a6',
        width: 10,
        points: [{ x: 100, y: 100 }],
      }),
    ).toBeNull()

    expect(
      createOpenStrokeCompoundBody({
        id: 'duplicate-points',
        color: '#14b8a6',
        width: 10,
        points: [
          { x: 120, y: 120 },
          { x: 120, y: 120 },
          { x: 120.2, y: 120.1 },
        ],
      }),
    ).toBeNull()
  })

  it('skips zero-length and non-finite points inside noisy paths without gaps or NaN values', () => {
    const noisyStroke = {
      id: 'noisy',
      color: '#f97316',
      width: 10,
      points: [
        { x: 10, y: 20 },
        { x: 10, y: 20 }, // duplicate
        { x: 10.3, y: 20.2 }, // sub-pixel jitter < 1px
        { x: Number.NaN, y: 40 }, // invalid NaN vertex
        { x: 60, y: Number.POSITIVE_INFINITY }, // invalid Infinity vertex
        { x: 110, y: 20 }, // valid 100px step from (10, 20)
        { x: 110.2, y: 20.1 }, // tiny trailing jitter
      ],
    }

    const segments = extractValidStrokeSegments(
      noisyStroke.points,
      noisyStroke.width,
      MIN_SEGMENT_LENGTH_PX,
    )
    expect(segments).toHaveLength(1)
    expect(segments[0]).toEqual({
      start: { x: 10, y: 20 },
      end: { x: 110, y: 20 },
      midpoint: { x: 60, y: 20 },
      length: 100,
      thickness: 10,
      angle: 0,
    })

    const compound = createOpenStrokeCompoundBody(noisyStroke)
    expect(compound).not.toBeNull()
    expect(compound?.segments).toHaveLength(1)
    expect(compound?.capCount).toBe(2)
    expect(Number.isFinite(compound!.body.position.x)).toBe(true)
    expect(Number.isFinite(compound!.body.position.y)).toBe(true)
    expect(Number.isFinite(compound!.body.inertia)).toBe(true)
  })

  it('bridges consecutive sub-threshold micro-steps once cumulative distance reaches threshold', () => {
    const microPoints = [
      { x: 0, y: 0 },
      { x: 0.4, y: 0 },
      { x: 0.8, y: 0 },
      { x: 1.5, y: 0 },
    ]

    const segments = extractValidStrokeSegments(microPoints, 8, 1)
    expect(segments).toHaveLength(1)
    expect(segments[0].start).toEqual({ x: 0, y: 0 })
    expect(segments[0].end).toEqual({ x: 1.5, y: 0 })
    expect(segments[0].length).toBeCloseTo(1.5, 10)
  })

  it('sanitizes invalid thickness/color metadata, hairpin overlap, and invalid stage sizes safely', () => {
    const badMetaCompound = createOpenStrokeCompoundBody({
      id: 'bad-meta',
      color: '   ',
      width: -4,
      points: [
        { x: 50, y: 50 },
        { x: 150, y: 50 },
        { x: 50, y: 50 }, // 180-degree foldback hairpin
      ],
    })

    expect(badMetaCompound).not.toBeNull()
    expect(badMetaCompound?.color).toBe(DEFAULT_STROKE_COLOR)
    expect(badMetaCompound?.width).toBe(DEFAULT_STROKE_WIDTH)
    expect(badMetaCompound?.segments).toHaveLength(2)
    expect(Number.isFinite(badMetaCompound!.body.mass)).toBe(true)
    expect(badMetaCompound!.body.mass).toBeGreaterThan(0)
    expect(Number.isFinite(badMetaCompound!.body.inertia)).toBe(true)

    expect(
      createNormalizedStrokeCompoundBody(
        {
          id: 'bad-stage',
          color: '#3b82f6',
          width: 10,
          points: [
            { x: 0.2, y: 0.2 },
            { x: 0.8, y: 0.2 },
          ],
        },
        { width: 0, height: 400 },
      ),
    ).toBeNull()

    expect(
      createNormalizedStrokeCompoundBody(
        {
          id: 'nan-points',
          color: '#3b82f6',
          width: 10,
          points: [
            { x: Number.NaN, y: 0.2 },
            { x: 0.8, y: Number.NEGATIVE_INFINITY },
          ],
        },
        { width: 800, height: 400 },
      ),
    ).toBeNull()
  })

  it('caps segment count per compound stroke while preserving endpoints', () => {
    // 140 sharp zigzag vertices that cannot simplify below tolerance
    const sharpZigzag = Array.from({ length: 140 }, (_, i) => ({
      x: 20 + i * 5,
      y: i % 2 === 0 ? 80 : 180,
    }))

    const boundedDefault = createOpenStrokeCompoundBody({
      id: 'huge-zigzag',
      color: '#14b8a6',
      width: 10,
      points: sharpZigzag,
    })

    expect(boundedDefault).not.toBeNull()
    expect(boundedDefault!.segments.length).toBeLessThanOrEqual(
      MAX_SEGMENTS_PER_COMPOUND,
    )
    expect(boundedDefault!.segments[0].start).toEqual(sharpZigzag[0])
    expect(
      boundedDefault!.segments[boundedDefault!.segments.length - 1].end,
    ).toEqual(sharpZigzag[sharpZigzag.length - 1])

    const customBounded = createOpenStrokeCompoundBody(
      {
        id: 'custom-zigzag',
        color: '#f97316',
        width: 10,
        points: sharpZigzag,
      },
      { maxSegments: 8, simplify: false, includeCaps: false },
    )
    expect(customBounded?.segments).toHaveLength(8)
    expect(customBounded?.parts).toHaveLength(8)
  })
})
