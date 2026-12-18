import { describe, expect, it } from 'vitest'
import {
  FIXED_TIMESTEP_MS,
  MAX_FRAME_DELTA_MS,
  computeFixedTimestepSteps,
  createStagePhysicsWorld,
  getVideoAlignedSpawnPoint,
  renderPhysicsBodies,
} from './stagePhysics'

describe('computeFixedTimestepSteps', () => {
  it('accumulates sub-frame deltas and runs fixed 16.67ms steps consistently', () => {
    // First timestamp anchors the clock with 0 steps
    const first = computeFixedTimestepSteps(null, 1000, 0)
    expect(first.stepsToRun).toBe(0)
    expect(first.nextTimestampMs).toBe(1000)

    // 10ms later -> accumulates, still under 16.67ms
    const second = computeFixedTimestepSteps(
      first.nextTimestampMs,
      1010,
      first.nextAccumulatorMs,
    )
    expect(second.stepsToRun).toBe(0)
    expect(second.nextAccumulatorMs).toBeCloseTo(10, 5)
    expect(second.wasCapped).toBe(false)

    // 10ms more -> 20ms >= 16.67ms -> runs 1 fixed step and carries ~3.33ms remainder
    const third = computeFixedTimestepSteps(
      second.nextTimestampMs,
      1020,
      second.nextAccumulatorMs,
    )
    expect(third.stepsToRun).toBe(1)
    expect(third.nextAccumulatorMs).toBeCloseTo(20 - FIXED_TIMESTEP_MS, 5)
    expect(third.wasCapped).toBe(false)
  })

  it('caps huge tab-resume gaps to MAX_FRAME_DELTA_MS so physics never explodes', () => {
    const resumeAfterTenSeconds = computeFixedTimestepSteps(1000, 11_000, 0)

    expect(resumeAfterTenSeconds.wasCapped).toBe(true)
    expect(resumeAfterTenSeconds.frameDeltaMs).toBe(MAX_FRAME_DELTA_MS)
    // 50ms / (1000 / 60)ms -> 2 full 16.67ms substeps (instead of ~600 steps)
    expect(resumeAfterTenSeconds.stepsToRun).toBe(2)
    expect(resumeAfterTenSeconds.nextTimestampMs).toBe(11_000)
  })

  it('guards against duplicate, backward, or non-finite timestamps', () => {
    const backward = computeFixedTimestepSteps(500, 480, 0)
    expect(backward.frameDeltaMs).toBe(0)
    expect(backward.stepsToRun).toBe(0)

    const invalid = computeFixedTimestepSteps(500, Number.NaN, 4)
    expect(invalid.stepsToRun).toBe(0)
    expect(invalid.nextTimestampMs).toBe(500)
  })
})

describe('getVideoAlignedSpawnPoint & createStagePhysicsWorld', () => {
  it('aligns default spawn coordinates with letterboxed or pillarboxed video stage geometry', () => {
    const stage16x9 = { width: 960, height: 540 }
    const webcam4x3 = { width: 640, height: 480 }

    const aligned = getVideoAlignedSpawnPoint(stage16x9, webcam4x3)
    expect(aligned).toEqual({ x: 480, y: 36 })

    // Null stage returns null safely
    expect(getVideoAlignedSpawnPoint({ width: 0, height: 540 }, webcam4x3)).toBeNull()
  })

  it('steps dynamic bodies in stage logical coordinates and caps tab-resume simulation steps', () => {
    const world = createStagePhysicsWorld({ width: 960, height: 540 })
    const spawned = world.spawnBall({ position: { x: 480, y: 40 }, radius: 20 })
    expect(spawned).not.toBeNull()

    // Anchor timestamp at t=0
    expect(world.stepAtTimestamp(0)).toBe(false)
    // Normal ~17ms tick runs 1 fixed step
    expect(world.stepAtTimestamp(17)).toBe(true)

    const afterOneStep = world.getRenderBodies()[0]
    expect(afterOneStep.x).toBeCloseTo(480, 5)
    expect(afterOneStep.y).toBeGreaterThan(40)

    // Jump 20 seconds (tab backgrounded): must cap delta cleanly to <= 3 substeps
    world.stepAtTimestamp(20_017)
    const diag = world.getDiagnostics()
    expect(diag.cappedFrameCount).toBe(1)
    expect(diag.lastFrameDeltaMs).toBe(MAX_FRAME_DELTA_MS)
    expect(diag.totalSubsteps).toBeLessThanOrEqual(4)

    world.dispose()
    expect(world.isDisposed()).toBe(true)
    expect(world.getDiagnostics().bodyCount).toBe(0)
  })

  it('prunes balls that fall well past the bottom before boundaries exist and clears cleanly', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    world.spawnBall({ position: { x: 400, y: 40 } })

    let timeMs = 0
    world.stepAtTimestamp(timeMs)
    for (let i = 0; i < 120; i += 1) {
      timeMs += 17
      world.stepAtTimestamp(timeMs)
    }

    const removed = world.pruneOffstageDynamicBodies(100)
    expect(removed).toBe(1)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)

    world.spawnBall({ position: { x: 200, y: 60 } })
    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)
    world.clearDynamicBodies()
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)

    world.dispose()
  })
})

describe('renderPhysicsBodies', () => {
  it('uses Canvas 2D save/translate/rotate/restore transforms per body', () => {
    const calls: string[] = []
    const mockCtx = {
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: (x: number, y: number) => calls.push(`translate:${x},${y}`),
      rotate: (angle: number) => calls.push(`rotate:${angle.toFixed(2)}`),
      beginPath: () => calls.push('beginPath'),
      arc: (x: number, y: number, r: number) => calls.push(`arc:${x},${y},${r}`),
      fill: () => calls.push('fill'),
      moveTo: () => calls.push('moveTo'),
      lineTo: () => calls.push('lineTo'),
      stroke: () => calls.push('stroke'),
      fillRect: (x: number, y: number, w: number, h: number) =>
        calls.push(`fillRect:${x},${y},${w},${h}`),
      strokeRect: (x: number, y: number, w: number, h: number) =>
        calls.push(`strokeRect:${x},${y},${w},${h}`),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D

    renderPhysicsBodies(mockCtx, [
      {
        id: 1,
        label: 'stage-ball',
        kind: 'circle',
        x: 480,
        y: 120,
        angle: 0.5,
        radius: 20,
        fillColor: '#f97316',
        strokeColor: '#ffffff',
        isStatic: false,
      },
    ])

    expect(calls).toEqual([
      'save',
      'translate:480,120',
      'rotate:0.50',
      'beginPath',
      'arc:0,0,20',
      'fill',
      'stroke',
      'beginPath',
      'moveTo',
      'lineTo',
      'stroke',
      'restore',
    ])
  })
})
