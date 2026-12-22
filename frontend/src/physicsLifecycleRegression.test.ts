import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_DYNAMIC_BODIES,
  DEFAULT_MAX_WORLD_PARTS,
  STAGE_BOUNDARY_INSET,
  createStagePhysicsWorld,
} from './stagePhysics'
import { MAX_SEGMENTS_PER_COMPOUND } from './strokePhysicsBody'
import { transferExistingStrokesToPhysics } from './strokeOwnership'
import type { StrokePath } from './strokeRenderer'

describe('Week 4 body lifecycle, gravity direction, and clear stress regression', () => {
  it('spawns open and closed shapes, drops both downward (+Y gravity), and leaves no static duplicates', () => {
    const stageSize = { width: 960, height: 540 }
    const world = createStagePhysicsWorld(stageSize)

    const openL: StrokePath = {
      id: 'open-l',
      color: '#14b8a6',
      width: 12,
      points: [
        { x: 0.2, y: 0.15 },
        { x: 0.2, y: 0.3 },
        { x: 0.35, y: 0.3 },
      ],
    }

    const closedBox: StrokePath = {
      id: 'closed-box',
      color: '#3b82f6',
      width: 16,
      points: [
        { x: 0.6, y: 0.12 },
        { x: 0.72, y: 0.12 },
        { x: 0.72, y: 0.26 },
        { x: 0.6, y: 0.26 },
        { x: 0.6, y: 0.12 },
      ],
    }

    const transfer = transferExistingStrokesToPhysics([openL, closedBox], (s) =>
      world.spawnStrokeBody(s),
    )

    expect(transfer.spawnedBodies).toHaveLength(2)
    expect(transfer.remainingStrokes).toEqual([]) // Zero duplicate static strokes left behind

    const initOpen = transfer.spawnedBodies.find(
      (b) => b.sourceStrokeId === 'open-l',
    )!
    const initClosed = transfer.spawnedBodies.find(
      (b) => b.sourceStrokeId === 'closed-box',
    )!
    expect(initOpen.kind).toBe('compound')
    expect(initClosed.kind).toBe('polygon')

    // Step monotonically forward: verify gravity pulls downward (+Y accelerates early)
    world.stepAtTimestamp(0)
    world.stepAtTimestamp(17)
    const step1Closed = world
      .getRenderBodies()
      .find((b) => b.sourceStrokeId === 'closed-box')!
    world.stepAtTimestamp(34)
    const step2Closed = world
      .getRenderBodies()
      .find((b) => b.sourceStrokeId === 'closed-box')!

    const dy1 = step1Closed.y - initClosed.y
    const dy2 = step2Closed.y - step1Closed.y
    expect(dy1).toBeGreaterThan(0)
    expect(dy2).toBeGreaterThan(dy1) // Downward gravitational acceleration

    // Run until both hit & bounce on the floor inside bounds
    let nowMs = 34
    for (let i = 0; i < 120; i += 1) {
      nowMs += 17
      world.stepAtTimestamp(nowMs)
    }

    const finalBodies = world.getRenderBodies()
    const finalOpen = finalBodies.find((b) => b.sourceStrokeId === 'open-l')!
    const finalClosed = finalBodies.find(
      (b) => b.sourceStrokeId === 'closed-box',
    )!

    expect(finalOpen.y).toBeGreaterThan(initOpen.y + 80)
    expect(finalClosed.y).toBeGreaterThan(initClosed.y + 80)
    expect(finalOpen.y).toBeLessThanOrEqual(stageSize.height - STAGE_BOUNDARY_INSET)
    expect(finalClosed.y).toBeLessThanOrEqual(stageSize.height - STAGE_BOUNDARY_INSET)

    world.dispose()
  })

  it('survives 50 repeated spawn -> simulate -> clear -> restart cycles without leaking bodies or metadata', () => {
    const world = createStagePhysicsWorld({ width: 960, height: 540 })

    for (let cycle = 0; cycle < 50; cycle += 1) {
      world.spawnBall({ position: { x: 480, y: 60 } })
      world.spawnStrokeBody({
        id: `cycle-stroke-${cycle}`,
        color: '#f97316',
        width: 10,
        points: [
          { x: 0.3, y: 0.15 },
          { x: 0.45, y: 0.15 },
          { x: 0.38, y: 0.3 },
          { x: 0.3, y: 0.15 },
        ],
      })

      expect(world.getDiagnostics().dynamicBodyCount).toBe(2)

      world.stepAtTimestamp(cycle * 100)
      world.stepAtTimestamp(cycle * 100 + 17)
      world.stepAtTimestamp(cycle * 100 + 34)

      world.clearDynamicBodies()
      const afterClear = world.getDiagnostics()
      expect(afterClear.dynamicBodyCount).toBe(0)
      expect(afterClear.dynamicPartCount).toBe(0)
      expect(afterClear.staticBodyCount).toBe(4)
      expect(afterClear.bodyCount).toBe(4)
      expect(world.getTrackedStrokeIds()).toEqual([])
    }

    // Repeated resize restarts also keep world bounded cleanly
    expect(world.rebuildForResize({ width: 640, height: 360 })).toBe(true)
    expect(world.rebuildForResize({ width: 960, height: 540 })).toBe(true)
    expect(world.getDiagnostics().bodyCount).toBe(4)

    world.dispose()
    expect(world.getDiagnostics().bodyCount).toBe(0)
  })

  it('keeps complex high-vertex drawings bounded within part and object performance budgets', () => {
    const world = createStagePhysicsWorld({ width: 960, height: 540 })

    // Complex 600-point oscillatory scribble
    const complexPoints = Array.from({ length: 600 }, (_, i) => ({
      x: 0.1 + (i / 600) * 0.8,
      y: 0.3 + Math.sin(i * 0.4) * 0.15,
    }))

    const complexSnapshot = world.spawnStrokeBody({
      id: 'complex-wave',
      color: '#ec4899',
      width: 10,
      points: complexPoints,
    })

    expect(complexSnapshot).not.toBeNull()
    expect(complexSnapshot?.kind).toBe('compound')
    expect(complexSnapshot!.rawVertexCount).toBe(600)
    expect(complexSnapshot!.simplifiedVertexCount!).toBeLessThan(600)
    // Segment cap (64 rectangles + <=65 caps = <=129 parts) keeps single compound well under world budget
    expect(complexSnapshot!.parts!.length).toBeLessThanOrEqual(
      MAX_SEGMENTS_PER_COMPOUND * 2 + 1,
    )

    const diag = world.getDiagnostics()
    expect(diag.maxDynamicBodies).toBe(DEFAULT_MAX_DYNAMIC_BODIES)
    expect(diag.maxWorldParts).toBe(DEFAULT_MAX_WORLD_PARTS)
    expect(diag.dynamicPartCount).toBeLessThanOrEqual(DEFAULT_MAX_WORLD_PARTS)

    world.dispose()
  })
})
