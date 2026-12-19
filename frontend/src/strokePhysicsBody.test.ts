import { describe, expect, it } from 'vitest'
import {
  computeSegmentSpec,
  createNormalizedStrokeCompoundBody,
  createOpenStrokeCompoundBody,
} from './strokePhysicsBody'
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
})
