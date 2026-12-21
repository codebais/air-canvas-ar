import { describe, expect, it } from 'vitest'
import {
  PHYSICS_COLLISION_CATEGORY,
  createStagePhysicsWorld,
} from './stagePhysics'
import {
  resolveFinalizedStrokeOwnership,
  transferExistingStrokesToPhysics,
} from './strokeOwnership'
import type { StrokePath } from './strokeRenderer'

describe('release-to-physics ownership transfer', () => {
  it('moves finalized multi-point strokes into physics and removes them from static artwork', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    const triangleStroke: StrokePath = {
      id: 'stroke-tri',
      color: '#3b82f6',
      width: 10,
      points: [
        { x: 0.4, y: 0.2 },
        { x: 0.6, y: 0.2 },
        { x: 0.5, y: 0.4 },
        { x: 0.4, y: 0.2 },
      ],
    }

    const result = resolveFinalizedStrokeOwnership(
      triangleStroke,
      [],
      true,
      (stroke) => world.spawnStrokeBody(stroke),
    )

    expect(result.transferred).toBe(true)
    expect(result.spawnedBody).not.toBeNull()
    expect(result.spawnedBody?.sourceStrokeId).toBe('stroke-tri')
    // Must not keep duplicate static copy once transferred
    expect(result.completedStrokes).toEqual([])
    expect(world.getTrackedStrokeIds()).toEqual(['stroke-tri'])

    world.dispose()
  })

  it('keeps static strokes when release-to-physics is disabled or stroke is a single dot', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    const lineStroke: StrokePath = {
      id: 'stroke-line',
      color: '#14b8a6',
      width: 8,
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.5, y: 0.2 },
      ],
    }
    const dotStroke: StrokePath = {
      id: 'stroke-dot',
      color: '#f97316',
      width: 12,
      points: [{ x: 0.3, y: 0.3 }],
    }

    const disabledTransfer = resolveFinalizedStrokeOwnership(
      lineStroke,
      [],
      false,
      (s) => world.spawnStrokeBody(s),
    )
    expect(disabledTransfer.transferred).toBe(false)
    expect(disabledTransfer.completedStrokes).toEqual([lineStroke])

    // 1-point dot cannot form segments, so it safely stays static rather than vanishing
    const dotTransfer = resolveFinalizedStrokeOwnership(
      dotStroke,
      disabledTransfer.completedStrokes,
      true,
      (s) => world.spawnStrokeBody(s),
    )
    expect(dotTransfer.transferred).toBe(false)
    expect(dotTransfer.completedStrokes).toEqual([lineStroke, dotStroke])

    // Manual batch transfer moves only convertible strokes and removes their IDs from static layer
    const batch = transferExistingStrokesToPhysics(
      dotTransfer.completedStrokes,
      (s) => world.spawnStrokeBody(s),
    )
    expect(batch.spawnedStrokeIds).toEqual(['stroke-line'])
    expect(batch.remainingStrokes).toEqual([dotStroke])
    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)

    world.dispose()
  })
})

describe('initial world alignment, collision filters, and clear cleanup', () => {
  it('spawns released polygon aligned to drawn stage pixels at center of mass and falls under gravity', () => {
    const stageSize = { width: 800, height: 400 }
    const world = createStagePhysicsWorld(stageSize)

    const triangle: StrokePath = {
      id: 'aligned-tri',
      color: '#14b8a6',
      width: 10,
      points: [
        { x: 0.25, y: 0.1 }, // (200, 40)
        { x: 0.5, y: 0.1 }, // (400, 40)
        { x: 0.375, y: 0.35 }, // (300, 140)
        { x: 0.25, y: 0.1 },
      ],
    }

    const spawned = world.spawnStrokeBody(triangle)
    expect(spawned).not.toBeNull()
    expect(spawned?.kind).toBe('polygon')
    if (!spawned || spawned.kind !== 'polygon' || !spawned.localVertices) return

    // Initially angle === 0 and world vertices reconstruct exact drawn stage pixels
    expect(spawned.angle).toBe(0)
    expect(spawned.x).toBeCloseTo(300, 1)
    expect(spawned.y).toBeCloseTo((40 + 40 + 140) / 3, 1)

    const reconstructedWorldVertices = spawned.localVertices.map((local) => ({
      x: Math.round(spawned.x + local.x),
      y: Math.round(spawned.y + local.y),
    }))
    expect(reconstructedWorldVertices).toEqual([
      { x: 200, y: 40 },
      { x: 400, y: 40 },
      { x: 300, y: 140 },
    ])

    // Step physics: shape falls downward under gravity
    let timeMs = 0
    world.stepAtTimestamp(timeMs)
    for (let i = 0; i < 45; i += 1) {
      timeMs += 17
      world.stepAtTimestamp(timeMs)
    }

    const afterFall = world
      .getRenderBodies()
      .find((body) => body.sourceStrokeId === 'aligned-tri')!
    expect(afterFall.y).toBeGreaterThan(spawned.y + 30)
    expect(afterFall.y).toBeLessThan(stageSize.height)

    world.dispose()
  })

  it('assigns distinct collision categories across boundaries, strokes, and test balls', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    world.spawnBall({ position: { x: 200, y: 80 } })
    world.spawnStrokeBody({
      id: 'stroke-col',
      color: '#ec4899',
      width: 10,
      points: [
        { x: 0.4, y: 0.2 },
        { x: 0.6, y: 0.2 },
      ],
    })

    const snapshots = world.getRenderBodies()
    const walls = snapshots.filter((b) => b.isStatic)
    const balls = snapshots.filter((b) => b.label === 'stage-ball')
    const strokes = snapshots.filter((b) => b.sourceStrokeId === 'stroke-col')

    expect(walls.every((w) => w.collisionCategory === PHYSICS_COLLISION_CATEGORY.BOUNDARY)).toBe(true)
    expect(balls[0].collisionCategory).toBe(PHYSICS_COLLISION_CATEGORY.TEST_BALL)
    expect(strokes[0].collisionCategory).toBe(PHYSICS_COLLISION_CATEGORY.STROKE)

    world.dispose()
  })

  it('removes both dynamic bodies and associated stroke metadata on clearDynamicBodies', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    world.spawnStrokeBody({
      id: 's1',
      color: '#14b8a6',
      width: 10,
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.2 },
      ],
    })
    world.spawnStrokeBody({
      id: 's2',
      color: '#f97316',
      width: 10,
      points: [
        { x: 0.5, y: 0.1 },
        { x: 0.7, y: 0.1 },
        { x: 0.6, y: 0.3 },
        { x: 0.5, y: 0.1 },
      ],
    })

    expect(world.getDiagnostics().dynamicBodyCount).toBe(2)
    expect(world.getTrackedStrokeIds()).toEqual(['s1', 's2'])

    world.clearDynamicBodies()

    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)
    expect(world.getDiagnostics().staticBodyCount).toBe(4)
    expect(world.getTrackedStrokeIds()).toEqual([])
    expect(world.getRenderBodies().every((b) => b.isStatic)).toBe(true)

    world.dispose()
  })
})
