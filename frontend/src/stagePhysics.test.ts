import { describe, expect, it } from 'vitest'
import {
  FIXED_TIMESTEP_MS,
  MAX_FRAME_DELTA_MS,
  STAGE_BOUNDARY_INSET,
  STAGE_RESIZE_POLICY,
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

    const afterOneStep = world
      .getRenderBodies()
      .find((body) => body.label === 'stage-ball')
    expect(afterOneStep).toBeDefined()
    expect(afterOneStep!.x).toBeCloseTo(480, 5)
    expect(afterOneStep!.y).toBeGreaterThan(40)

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

  it('creates static floor, walls, and ceiling that keep falling and moving balls contained', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    const initialDiag = world.getDiagnostics()
    expect(initialDiag.staticBodyCount).toBe(4)
    expect(initialDiag.dynamicBodyCount).toBe(0)

    const labels = world.getRenderBodies().map((b) => b.label)
    expect(labels).toContain('stage-wall-floor')
    expect(labels).toContain('stage-wall-left')
    expect(labels).toContain('stage-wall-right')
    expect(labels).toContain('stage-wall-ceiling')

    // Give a ball fast horizontal velocity toward the right wall + let gravity pull it to the floor
    world.spawnBall({
      position: { x: 700, y: 200 },
      initialVelocity: { x: 18, y: 0 },
      radius: 20,
      restitution: 0.8,
    })

    let timeMs = 0
    world.stepAtTimestamp(timeMs)
    let hitFloorOrWall = false

    for (let i = 0; i < 120; i += 1) {
      timeMs += 17
      world.stepAtTimestamp(timeMs)
      const ball = world.getRenderBodies().find((b) => b.label === 'stage-ball')!
      // Ball center stays comfortably inside stage floor & side walls
      expect(ball.x).toBeGreaterThanOrEqual(STAGE_BOUNDARY_INSET)
      expect(ball.x).toBeLessThanOrEqual(800 - STAGE_BOUNDARY_INSET)
      expect(ball.y).toBeLessThanOrEqual(450 - STAGE_BOUNDARY_INSET)

      if (ball.x < 700) {
        hitFloorOrWall = true
      }
    }

    // Ball bounced back left off the right wall instead of flying offscreen
    expect(hitFloorOrWall).toBe(true)

    // Out-of-bounds pruner still sweeps explicit rogue offstage spawns while keeping static walls
    world.spawnBall({ position: { x: 400, y: 900 } })
    const pruned = world.pruneOffstageDynamicBodies(100)
    expect(pruned).toBe(1)
    expect(world.getDiagnostics().staticBodyCount).toBe(4)

    world.clearDynamicBodies()
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)
    expect(world.getDiagnostics().staticBodyCount).toBe(4)

    world.dispose()
  })

  it('rebuilds boundaries and resets dynamic bodies on stage resize per STAGE_RESIZE_POLICY', () => {
    expect(STAGE_RESIZE_POLICY).toBe('rebuild-and-reset')

    const world = createStagePhysicsWorld({ width: 960, height: 540 })
    world.spawnBall({ position: { x: 850, y: 120 } })
    world.stepAtTimestamp(0)
    world.stepAtTimestamp(17)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)

    // Identical size is a safe no-op that preserves active balls
    expect(world.rebuildForResize({ width: 960, height: 540 })).toBe(false)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)
    expect(world.getDiagnostics().resizeCount).toBe(0)

    // Resizing to smaller stage rebuilds walls cleanly and clears old dynamic bodies
    expect(world.rebuildForResize({ width: 480, height: 270 })).toBe(true)
    const afterResize = world.getDiagnostics()
    expect(afterResize.stageSize).toEqual({ width: 480, height: 270 })
    expect(afterResize.staticBodyCount).toBe(4)
    expect(afterResize.dynamicBodyCount).toBe(0)
    expect(afterResize.resizeCount).toBe(1)
    expect(afterResize.totalSubsteps).toBe(0)

    const rightWall = world
      .getRenderBodies()
      .find((b) => b.label === 'stage-wall-right')!
    const floorWall = world
      .getRenderBodies()
      .find((b) => b.label === 'stage-wall-floor')!

    // Inner faces align with 480 - inset (474) and 270 - inset (264)
    expect(rightWall.x - rightWall.width! / 2).toBe(480 - STAGE_BOUNDARY_INSET)
    expect(floorWall.y - floorWall.height! / 2).toBe(270 - STAGE_BOUNDARY_INSET)

    // Dropping a ball in the resized world bounces inside the new 270px-tall floor
    world.spawnBall({ position: { x: 240, y: 40 }, radius: 18 })
    let t = 0
    world.stepAtTimestamp(t)
    for (let i = 0; i < 90; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }
    const ball = world.getRenderBodies().find((b) => b.label === 'stage-ball')!
    expect(ball.y).toBeLessThanOrEqual(270 - STAGE_BOUNDARY_INSET)

    world.dispose()
  })

  it('pauses cleanly without large time jumps on resume and resets full simulation state', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })
    const ball = world.spawnBall({ position: { x: 400, y: 120 } })!

    world.stepAtTimestamp(0)
    world.stepAtTimestamp(17)
    const beforePauseY = world.getRenderBodies().find((b) => b.id === ball.id)!.y
    const substepsBeforePause = world.getDiagnostics().totalSubsteps
    expect(substepsBeforePause).toBe(1)

    // Pausing holds all bodies still and skips steps even as wall-clock advances
    expect(world.setPaused(true)).toBe(true)
    expect(world.getDiagnostics().isPaused).toBe(true)
    expect(world.stepAtTimestamp(5000)).toBe(false)
    expect(world.stepAtTimestamp(5100)).toBe(false)
    expect(world.getRenderBodies().find((b) => b.id === ball.id)!.y).toBe(beforePauseY)
    expect(world.getDiagnostics().totalSubsteps).toBe(substepsBeforePause)

    // Resuming resets frame timing so the long pause does not create a catch-up jump
    expect(world.setPaused(false)).toBe(false)
    expect(world.stepAtTimestamp(5200)).toBe(false)
    expect(world.stepAtTimestamp(5217)).toBe(true)
    expect(world.getDiagnostics().cappedFrameCount).toBe(0)
    expect(world.getDiagnostics().totalSubsteps).toBe(substepsBeforePause + 1)

    // Reset simulation clears dynamic objects, resets pause + counters, and keeps walls
    const resetResult = world.resetSimulation()
    expect(resetResult.clearedDynamicCount).toBe(1)
    const afterReset = world.getDiagnostics()
    expect(afterReset.isPaused).toBe(false)
    expect(afterReset.dynamicBodyCount).toBe(0)
    expect(afterReset.staticBodyCount).toBe(4)
    expect(afterReset.totalSubsteps).toBe(0)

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
