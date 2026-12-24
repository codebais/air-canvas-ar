import { describe, expect, it } from 'vitest'
import {
  HAND_INDEX_MCP_INDEX,
  HAND_MIDDLE_MCP_INDEX,
  HAND_PINKY_MCP_INDEX,
  HAND_WRIST_INDEX,
  MAX_HAND_HEIGHT_PX,
  MAX_HAND_WIDTH_PX,
  MIN_HAND_HEIGHT_PX,
  MIN_HAND_WIDTH_PX,
  computeHandColliderFromHand,
} from './handCollider'
import {
  EMPTY_HAND_TRACKING_FRAME,
  HAND_LANDMARK_COUNT,
  type TrackedHand,
} from './handLandmarks'
import { renderOverlayCanvas } from './overlayRenderer'
import { EMPTY_POSE_TRACKING_FRAME } from './poseLandmarks'
import {
  DEFAULT_MAX_PROXY_STEP_ANGLE_RAD,
  DEFAULT_MAX_PROXY_STEP_DISPLACEMENT_PX,
  createStagePhysicsWorld,
} from './stagePhysics'
import type { Point2D } from './videoGeometry'

function makeHandLandmarks(
  overrides: Partial<Record<number, Point2D>> = {},
): Point2D[] {
  const landmarks: Point2D[] = Array.from({ length: HAND_LANDMARK_COUNT }, () => ({
    x: 0.5,
    y: 0.5,
  }))

  landmarks[HAND_WRIST_INDEX] = { x: 0.5, y: 0.65 }
  landmarks[HAND_INDEX_MCP_INDEX] = { x: 0.54, y: 0.55 }
  landmarks[HAND_MIDDLE_MCP_INDEX] = { x: 0.5, y: 0.53 }
  landmarks[HAND_PINKY_MCP_INDEX] = { x: 0.46, y: 0.55 }

  for (const [index, point] of Object.entries(overrides)) {
    if (point) {
      landmarks[Number(index)] = point
    }
  }

  return landmarks
}

function makeTrackedHand(overrides: Partial<TrackedHand> = {}): TrackedHand {
  const landmarks = overrides.landmarks ?? makeHandLandmarks()
  return {
    landmarks,
    thumbTip: landmarks[4] ?? { x: 0.55, y: 0.5 },
    indexTip: landmarks[8] ?? { x: 0.52, y: 0.45 },
    handedness: 'Right',
    confidence: 0.92,
    ...overrides,
  }
}

describe('computeHandColliderFromHand', () => {
  const stageSize = { width: 960, height: 540 }
  const videoSize = { width: 960, height: 540 }

  it('returns null for missing hand, incomplete landmarks, low confidence, or tiny palm span', () => {
    expect(computeHandColliderFromHand(null, videoSize, stageSize)).toBeNull()
    expect(computeHandColliderFromHand(makeTrackedHand(), null, stageSize)).toBeNull()
    expect(
      computeHandColliderFromHand(makeTrackedHand(), videoSize, {
        width: 0,
        height: 540,
      }),
    ).toBeNull()

    expect(
      computeHandColliderFromHand(
        makeTrackedHand({ landmarks: [{ x: 0.5, y: 0.5 }] }),
        videoSize,
        stageSize,
      ),
    ).toBeNull()

    expect(
      computeHandColliderFromHand(
        makeTrackedHand({ confidence: 0.3 }),
        videoSize,
        stageSize,
      ),
    ).toBeNull()

    // Tiny degenerate palm (< 8px)
    expect(
      computeHandColliderFromHand(
        makeTrackedHand({
          landmarks: makeHandLandmarks({
            [HAND_WRIST_INDEX]: { x: 0.5, y: 0.5 },
            [HAND_MIDDLE_MCP_INDEX]: { x: 0.501, y: 0.502 },
          }),
        }),
        videoSize,
        stageSize,
      ),
    ).toBeNull()
  })

  it('derives mirrored center, rotation angle, and clamped palm dimensions', () => {
    // Mirrored x: 0.25 normalized -> (1 - 0.25) * 960 = 720
    const hand = makeTrackedHand({
      landmarks: makeHandLandmarks({
        [HAND_WRIST_INDEX]: { x: 0.25, y: 0.7 },
        [HAND_MIDDLE_MCP_INDEX]: { x: 0.25, y: 0.5 },
        [HAND_INDEX_MCP_INDEX]: { x: 0.29, y: 0.52 },
        [HAND_PINKY_MCP_INDEX]: { x: 0.21, y: 0.52 },
      }),
    })

    const spec = computeHandColliderFromHand(hand, videoSize, stageSize)
    expect(spec).not.toBeNull()
    expect(spec?.x).toBeCloseTo(720, 4)
    expect(spec?.y).toBeCloseTo(0.6 * 540, 4)
    // Straight up in screen coords -> -PI/2
    expect(spec?.angle).toBeCloseTo(-Math.PI / 2, 4)
    // Palm length = 0.2 * 540 = 108px -> 108 * 1.15 = 124.2 clamped to MAX_HAND_WIDTH_PX
    expect(spec?.width).toBe(MAX_HAND_WIDTH_PX)
    // Knuckle span = 0.08 * 960 = 76.8px -> 76.8 * 1.3 clamped to MAX_HAND_HEIGHT_PX
    expect(spec?.height).toBe(MAX_HAND_HEIGHT_PX)
    expect(spec?.handedness).toBe('Right')
  })

  it('clamps minimum hand size when palm span is short but still valid', () => {
    const hand = makeTrackedHand({
      confidence: null,
      landmarks: makeHandLandmarks({
        [HAND_WRIST_INDEX]: { x: 0.5, y: 0.52 },
        [HAND_MIDDLE_MCP_INDEX]: { x: 0.5, y: 0.5 },
        [HAND_INDEX_MCP_INDEX]: { x: 0.5, y: 0.5 },
        [HAND_PINKY_MCP_INDEX]: { x: 0.5, y: 0.5 },
      }),
    })

    const spec = computeHandColliderFromHand(hand, videoSize, stageSize)
    expect(spec).not.toBeNull()
    expect(spec?.width).toBe(MIN_HAND_WIDTH_PX)
    expect(spec?.height).toBe(MIN_HAND_HEIGHT_PX)
  })
})

describe('moving hand proxy physics and once-per-tick updates', () => {
  it('moves existing proxies once per simulation tick and removes them on tracking loss', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    world.stepAtTimestamp(0)

    // First appearance creates the collider immediately so debug overlay sees it
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 300, width: 72, height: 44, angle: 0 },
    })
    expect(world.getDiagnostics().hasHandCollider).toBe(true)
    expect(world.getHandCollider()).toMatchObject({ x: 320, y: 300, angle: 0 })

    // Queueing a new target within per-tick caps does NOT move before a simulation step runs
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 326, y: 292, width: 72, height: 44, angle: 0.15 },
    })
    expect(world.stepAtTimestamp(4)).toBe(false)
    expect(world.getHandCollider()).toMatchObject({ x: 320, y: 300, angle: 0 })

    // Once a simulation tick executes (+17ms), target position and angle are applied
    expect(world.stepAtTimestamp(21)).toBe(true)
    const updated = world.getHandCollider()
    expect(updated?.x).toBeCloseTo(326, 4)
    expect(updated?.y).toBeCloseTo(292, 4)
    expect(updated?.angle).toBeCloseTo(0.15, 4)

    // Tracking loss removes hand proxy immediately
    world.queueMovingProxyTargets({ head: null, segments: [], hand: null })
    expect(world.getDiagnostics().hasHandCollider).toBe(false)
    expect(world.getHandCollider()).toBeNull()

    world.dispose()
  })

  it('upward-moving hand proxy deflects a falling ball higher than a stationary hand proxy', () => {
    const runTrial = (moveUpward: boolean) => {
      const world = createStagePhysicsWorld({ width: 640, height: 480 })
      const ball = world.spawnBall({ position: { x: 320, y: 180 }, radius: 18 })!
      let handY = 300
      world.queueMovingProxyTargets({
        head: null,
        segments: [],
        hand: { x: 320, y: handY, width: 84, height: 32, angle: 0 },
      })

      let t = 0
      world.stepAtTimestamp(t)
      let prevY = 180
      let rebounded = false
      let highestYAfterBounce = Number.POSITIVE_INFINITY

      for (let i = 0; i < 45; i += 1) {
        t += 17
        if (moveUpward && i >= 12 && i <= 20) {
          handY -= 9
        }
        world.queueMovingProxyTargets({
          head: null,
          segments: [],
          hand: { x: 320, y: handY, width: 84, height: 32, angle: 0 },
        })
        world.stepAtTimestamp(t)

        const currentBall = world.getRenderBodies().find((b) => b.id === ball.id)!
        if (currentBall.y < prevY) {
          rebounded = true
          if (currentBall.y < highestYAfterBounce) {
            highestYAfterBounce = currentBall.y
          }
        }
        prevY = currentBall.y
      }

      world.dispose()
      return { rebounded, highestYAfterBounce }
    }

    const staticResult = runTrial(false)
    const movingResult = runTrial(true)

    expect(staticResult.rebounded).toBe(true)
    expect(movingResult.rebounded).toBe(true)
    // Smaller screen Y means higher upward rebound (moving palm launches higher than drop height 180)
    expect(movingResult.highestYAfterBounce).toBeLessThan(180)
    expect(movingResult.highestYAfterBounce).toBeLessThan(
      staticResult.highestYAfterBounce - 40,
    )
  })

  it('clears stale proxy velocity once movement stops so resting contact does not launch ball', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    let t = 0
    world.stepAtTimestamp(t)

    // Fast upward swipe before ball arrives near hand
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 360, width: 84, height: 32, angle: 0 },
    })
    t += 17
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 300, width: 84, height: 32, angle: 0 },
    })
    world.stepAtTimestamp(t)

    // Hand holds stationary while ball falls onto it many ticks later
    const ball = world.spawnBall({ position: { x: 320, y: 240 }, radius: 18 })!
    for (let i = 0; i < 30; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const settledBall = world.getRenderBodies().find((b) => b.id === ball.id)!
    expect(settledBall.y).toBeGreaterThan(240)
    expect(settledBall.y).toBeLessThan(290)

    world.dispose()
  })

  it('resets hand collider state on rebuildForResize', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    world.syncHandCollider({ x: 200, y: 200, width: 60, height: 30, angle: 0.2 })
    expect(world.getDiagnostics().hasHandCollider).toBe(true)

    expect(world.rebuildForResize({ width: 800, height: 600 })).toBe(true)
    expect(world.getDiagnostics().hasHandCollider).toBe(false)
    expect(world.getHandCollider()).toBeNull()

    world.dispose()
  })

  it('caps per-tick linear and angular displacement across fast hand motions', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    let t = 0
    world.stepAtTimestamp(t)

    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 300, width: 72, height: 44, angle: 0 },
    })

    // Fast jump of 60px up and 0.88 rad twist (< 140px teleport threshold)
    t += 17
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 240, width: 72, height: 44, angle: 0.88 },
    })
    world.stepAtTimestamp(t)

    const afterTick1 = world.getHandCollider()!
    expect(afterTick1.y).toBeCloseTo(
      300 - DEFAULT_MAX_PROXY_STEP_DISPLACEMENT_PX,
      4,
    )
    expect(afterTick1.angle).toBeCloseTo(DEFAULT_MAX_PROXY_STEP_ANGLE_RAD, 4)
    expect(world.getDiagnostics().clampedStepCount).toBeGreaterThanOrEqual(1)
    expect(world.getDiagnostics().constrainedJumpCount).toBe(0)

    // Subsequent ticks finish closing the remaining displacement smoothly
    for (let i = 0; i < 6; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const settled = world.getHandCollider()!
    expect(settled.y).toBeCloseTo(240, 2)
    expect(settled.angle).toBeCloseTo(0.88, 2)

    world.dispose()
  })

  it('snaps large tracking teleports without imparting launch impulses to nearby objects', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    let t = 0
    world.stepAtTimestamp(t)

    // Start hand far away at bottom, place ball right near the teleport destination
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 450, width: 84, height: 32, angle: 0 },
    })
    const ball = world.spawnBall({ position: { x: 320, y: 248 }, radius: 18 })!

    // Single-frame 170px teleport (> 140px threshold) directly under the ball
    t += 17
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 280, width: 84, height: 32, angle: 0 },
    })
    world.stepAtTimestamp(t)

    expect(world.getHandCollider()?.y).toBeCloseTo(280, 4)
    expect(world.getDiagnostics().constrainedJumpCount).toBe(1)

    let highestY = Number.POSITIVE_INFINITY
    for (let i = 0; i < 20; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
      const currentBall = world.getRenderBodies().find((b) => b.id === ball.id)!
      if (currentBall.y < highestY) {
        highestY = currentBall.y
      }
    }

    // Without teleport velocity, ball settles gently on top instead of blasting upward
    expect(highestY).toBeGreaterThan(220)

    world.dispose()
  })

  it('prevents extreme launches when hand sweeps fast under a falling ball', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    const ball = world.spawnBall({ position: { x: 320, y: 200 }, radius: 18 })!
    world.queueMovingProxyTargets({
      head: null,
      segments: [],
      hand: { x: 320, y: 310, width: 84, height: 32, angle: 0 },
    })

    let t = 0
    world.stepAtTimestamp(t)
    let highestY = Number.POSITIVE_INFINITY

    for (let i = 0; i < 40; i += 1) {
      t += 17
      if (i === 12) {
        // Sudden 84px single-frame flick upward
        world.queueMovingProxyTargets({
          head: null,
          segments: [],
          hand: { x: 320, y: 226, width: 84, height: 32, angle: 0 },
        })
      }
      world.stepAtTimestamp(t)
      const currentBall = world.getRenderBodies().find((b) => b.id === ball.id)!
      if (currentBall.y < highestY) {
        highestY = currentBall.y
      }
    }

    expect(world.getDiagnostics().clampedStepCount).toBeGreaterThan(0)
    // Deflects ball upward above spawn point yet stays well inside the stage (no off-screen blast)
    expect(highestY).toBeLessThan(200)
    expect(highestY).toBeGreaterThan(0)

    world.dispose()
  })

  it('constrains head and arm segment jumps uniformly and resets counters on resize', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    let t = 0
    world.stepAtTimestamp(t)

    world.queueMovingProxyTargets({
      head: { x: 100, y: 120, radius: 36, source: 'ears' },
      segments: [
        {
          id: 'left-forearm',
          x: 200,
          y: 260,
          length: 90,
          thickness: 16,
          angle: 0,
        },
      ],
      hand: null,
    })

    // Head teleports 200px horizontally; forearm whips by 1.1 rad
    t += 17
    world.queueMovingProxyTargets({
      head: { x: 300, y: 120, radius: 36, source: 'ears' },
      segments: [
        {
          id: 'left-forearm',
          x: 200,
          y: 260,
          length: 90,
          thickness: 16,
          angle: 1.1,
        },
      ],
      hand: null,
    })
    world.stepAtTimestamp(t)

    expect(world.getHeadCollider()?.x).toBeCloseTo(300, 4)
    expect(world.getBodySegmentColliders()[0]?.angle).toBeCloseTo(
      DEFAULT_MAX_PROXY_STEP_ANGLE_RAD,
      4,
    )
    expect(world.getDiagnostics().constrainedJumpCount).toBe(1)
    expect(world.getDiagnostics().clampedStepCount).toBe(1)

    expect(world.rebuildForResize({ width: 800, height: 600 })).toBe(true)
    expect(world.getDiagnostics().constrainedJumpCount).toBe(0)
    expect(world.getDiagnostics().clampedStepCount).toBe(0)

    world.dispose()
  })
})

describe('overlayRenderer hand collider debug outline', () => {
  it('draws dashed hand rectangle only when showBodyColliders is enabled', () => {
    const createCanvasMock = () => {
      const rectCalls: Array<[number, number, number, number]> = []
      const dashCalls: number[][] = []
      const ctx = {
        setTransform: () => {},
        clearRect: () => {},
        save: () => {},
        restore: () => {},
        translate: () => {},
        rotate: () => {},
        setLineDash: (pattern: number[]) => dashCalls.push(pattern),
        strokeRect: (x: number, y: number, w: number, h: number) =>
          rectCalls.push([x, y, w, h]),
        beginPath: () => {},
        arc: () => {},
        stroke: () => {},
        fill: () => {},
        strokeStyle: '',
        fillStyle: '',
        lineWidth: 1,
      }
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ctx,
      } as unknown as HTMLCanvasElement
      return { canvas, rectCalls, dashCalls }
    }

    const baseOptions = {
      stageSize: { width: 800, height: 450 },
      videoDimensions: { width: 800, height: 450 },
      showCornerDots: false,
      showFingerDots: false,
      showPoseDots: false,
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
      handCollider: { x: 400, y: 260, width: 70, height: 40, angle: -0.5 },
    }

    const hidden = createCanvasMock()
    renderOverlayCanvas(hidden.canvas, { ...baseOptions, showBodyColliders: false })
    expect(hidden.rectCalls).toEqual([])
    expect(hidden.dashCalls).toEqual([])

    const visible = createCanvasMock()
    renderOverlayCanvas(visible.canvas, { ...baseOptions, showBodyColliders: true })
    expect(visible.dashCalls).toEqual([[6, 4]])
    expect(visible.rectCalls).toEqual([[-35, -20, 70, 40]])
  })
})
