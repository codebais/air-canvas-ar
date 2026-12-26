import { describe, expect, it } from 'vitest'
import { createStagePhysicsWorld } from './stagePhysics'
import type { StrokePath } from './strokeRenderer'

function makeOpenStroke(id: string, offsetX = 0): StrokePath {
  return {
    id,
    color: '#14b8a6',
    width: 10,
    points: [
      { x: 0.2 + offsetX, y: 0.2 },
      { x: 0.35 + offsetX, y: 0.25 },
    ],
  }
}

function makeTriangleStroke(id: string): StrokePath {
  return {
    id,
    color: '#3b82f6',
    width: 10,
    points: [
      { x: 0.4, y: 0.2 },
      { x: 0.6, y: 0.2 },
      { x: 0.5, y: 0.4 },
      { x: 0.4, y: 0.2 },
    ],
  }
}

describe('undo latest physics stroke (LIFO stack & Map lookup)', () => {
  it('undoes spawned strokes in LIFO order without disturbing earlier bodies or test balls', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    const ball1 = world.spawnBall({ position: { x: 160, y: 120 } })!
    const strokeA = world.spawnStrokeBody(makeOpenStroke('stroke-a', 0))!
    const strokeB = world.spawnStrokeBody(makeOpenStroke('stroke-b', 0.2))!
    const ball2 = world.spawnBall({ position: { x: 640, y: 120 } })!
    const strokeC = world.spawnStrokeBody(makeTriangleStroke('stroke-c'))!

    expect(ball1).not.toBeNull()
    expect(ball2).not.toBeNull()
    expect(strokeA.id).not.toBe(strokeB.id)
    expect(strokeB.id).not.toBe(strokeC.id)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(5)
    expect(world.getDiagnostics().undoStackCount).toBe(3)
    expect(world.getTrackedStrokeIds()).toEqual(['stroke-a', 'stroke-b', 'stroke-c'])

    // 1st undo pops stroke-c
    const undo1 = world.undoLatestStrokeBody()
    expect(undo1.undone).toBe(true)
    expect(undo1.removedBody?.id).toBe(strokeC.id)
    expect(undo1.removedBody?.sourceStrokeId).toBe('stroke-c')
    expect(undo1.skippedStaleIds).toBe(0)
    expect(undo1.remainingUndoCount).toBe(2)
    expect(world.getTrackedStrokeIds()).toEqual(['stroke-a', 'stroke-b'])
    expect(world.getDiagnostics().dynamicBodyCount).toBe(4)

    // 2nd undo pops stroke-b
    const undo2 = world.undoLatestStrokeBody()
    expect(undo2.undone).toBe(true)
    expect(undo2.removedBody?.id).toBe(strokeB.id)
    expect(undo2.removedBody?.sourceStrokeId).toBe('stroke-b')
    expect(undo2.remainingUndoCount).toBe(1)

    // 3rd undo pops stroke-a, leaving only the two test balls
    const undo3 = world.undoLatestStrokeBody()
    expect(undo3.undone).toBe(true)
    expect(undo3.removedBody?.id).toBe(strokeA.id)
    expect(undo3.remainingUndoCount).toBe(0)
    expect(world.getTrackedStrokeIds()).toEqual([])
    expect(world.getDiagnostics().dynamicBodyCount).toBe(2)
    expect(world.getDiagnostics().undoStackCount).toBe(0)

    // Subsequent undo does not delete test balls
    const undo4 = world.undoLatestStrokeBody()
    expect(undo4).toEqual({
      undone: false,
      removedBody: null,
      skippedStaleIds: 0,
      remainingUndoCount: 0,
    })
    expect(world.getDiagnostics().dynamicBodyCount).toBe(2)

    world.dispose()
  })

  it('handles repeated undo safely on empty or disposed worlds', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)
    expect(world.getDiagnostics().staticBodyCount).toBe(4)

    for (let i = 0; i < 4; i += 1) {
      expect(world.undoLatestStrokeBody()).toEqual({
        undone: false,
        removedBody: null,
        skippedStaleIds: 0,
        remainingUndoCount: 0,
      })
    }

    // Static stage walls must remain untouched
    expect(world.getDiagnostics().staticBodyCount).toBe(4)

    world.dispose()
    expect(world.undoLatestStrokeBody()).toEqual({
      undone: false,
      removedBody: null,
      skippedStaleIds: 0,
      remainingUndoCount: 0,
    })
  })

  it('resets both metadata map and undo stack on clear and resize, then supports fresh redraw', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    world.spawnStrokeBody(makeOpenStroke('before-clear-1', 0))
    world.spawnStrokeBody(makeOpenStroke('before-clear-2', 0.25))
    expect(world.getDiagnostics().undoStackCount).toBe(2)

    world.clearDynamicBodies()
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)
    expect(world.getDiagnostics().undoStackCount).toBe(0)
    expect(world.getTrackedStrokeIds()).toEqual([])
    expect(world.undoLatestStrokeBody()).toEqual({
      undone: false,
      removedBody: null,
      skippedStaleIds: 0,
      remainingUndoCount: 0,
    })

    // Redrawing after clear pushes cleanly onto a fresh stack
    const redrawn = world.spawnStrokeBody(makeTriangleStroke('after-clear'))!
    expect(redrawn).not.toBeNull()
    expect(world.getDiagnostics().undoStackCount).toBe(1)

    const undoneRedrawn = world.undoLatestStrokeBody()
    expect(undoneRedrawn.undone).toBe(true)
    expect(undoneRedrawn.removedBody?.sourceStrokeId).toBe('after-clear')
    expect(world.getDiagnostics().undoStackCount).toBe(0)

    // Resize reset clears stack too
    world.spawnStrokeBody(makeOpenStroke('before-resize'))
    expect(world.getDiagnostics().undoStackCount).toBe(1)
    expect(world.rebuildForResize({ width: 960, height: 540 })).toBe(true)
    expect(world.getDiagnostics().undoStackCount).toBe(0)
    expect(world.undoLatestStrokeBody().undone).toBe(false)

    world.dispose()
  })

  it('safely skips stale IDs after FIFO eviction without throwing or decrementing boundaries', () => {
    const world = createStagePhysicsWorld(
      { width: 800, height: 450 },
      { maxDynamicBodies: 2, maxWorldParts: 50 },
    )

    world.spawnStrokeBody(makeOpenStroke('evicted-1', 0))
    world.spawnStrokeBody(makeOpenStroke('kept-2', 0.2))
    world.spawnStrokeBody(makeOpenStroke('kept-3', 0.4))

    expect(world.getDiagnostics().evictedBodyCount).toBe(1)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(2)
    // Stack lazily retained all 3 pushed IDs (evicted-1 becomes stale)
    expect(world.getDiagnostics().undoStackCount).toBe(3)

    expect(world.undoLatestStrokeBody().removedBody?.sourceStrokeId).toBe('kept-3')
    expect(world.undoLatestStrokeBody().removedBody?.sourceStrokeId).toBe('kept-2')

    // Popping evicted-1 skips stale entry safely and reports skippedStaleIds
    const staleResult = world.undoLatestStrokeBody()
    expect(staleResult).toEqual({
      undone: false,
      removedBody: null,
      skippedStaleIds: 1,
      remainingUndoCount: 0,
    })
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)
    expect(world.getDiagnostics().undoStackCount).toBe(0)

    world.dispose()
  })

  it('skips pruned stale IDs on top of stack and undoes the newest still-live body', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    // Centered stroke (~400, 135) stays inside -200 prune margin; edge stroke (~720, 360) gets pruned
    world.spawnStrokeBody({
      id: 'keep-onstage',
      color: '#14b8a6',
      width: 10,
      points: [
        { x: 0.45, y: 0.3 },
        { x: 0.55, y: 0.3 },
      ],
    })
    world.spawnStrokeBody({
      id: 'pruned-edge',
      color: '#f97316',
      width: 10,
      points: [
        { x: 0.85, y: 0.8 },
        { x: 0.95, y: 0.8 },
      ],
    })

    const prunedCount = world.pruneOffstageDynamicBodies(-200)
    expect(prunedCount).toBe(1)
    expect(world.getTrackedStrokeIds()).toEqual(['keep-onstage'])

    // Single undo skips stale pruned-edge ID and removes live keep-onstage
    const result = world.undoLatestStrokeBody()
    expect(result.undone).toBe(true)
    expect(result.skippedStaleIds).toBe(1)
    expect(result.removedBody?.sourceStrokeId).toBe('keep-onstage')
    expect(result.remainingUndoCount).toBe(0)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)

    world.dispose()
  })
})
