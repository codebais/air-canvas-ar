import { describe, expect, it } from 'vitest'
import {
  FALLBACK_HEAD_RADIUS_RATIO,
  MAX_HEAD_RADIUS_PX,
  MIN_HEAD_RADIUS_PX,
  clampHeadRadius,
  computeHeadColliderFromPose,
} from './headCollider'
import { renderOverlayCanvas } from './overlayRenderer'
import { EMPTY_HAND_TRACKING_FRAME } from './handLandmarks'
import { EMPTY_POSE_TRACKING_FRAME, type PoseBodyLandmarks } from './poseLandmarks'
import {
  PHYSICS_COLLISION_CATEGORY,
  createStagePhysicsWorld,
} from './stagePhysics'

function makePose(overrides: Partial<PoseBodyLandmarks> = {}): PoseBodyLandmarks {
  return {
    head: { x: 0.5, y: 0.35 },
    leftEar: { x: 0.58, y: 0.35 },
    rightEar: { x: 0.42, y: 0.35 },
    leftShoulder: { x: 0.65, y: 0.55 },
    rightShoulder: { x: 0.35, y: 0.55 },
    leftElbow: null,
    rightElbow: null,
    leftWrist: null,
    rightWrist: null,
    ...overrides,
  }
}

describe('computeHeadColliderFromPose & radius clamping', () => {
  const stageSize = { width: 960, height: 540 }
  const videoSize = { width: 960, height: 540 }

  it('returns null when pose, nose landmark, video dimensions, or stage size are missing', () => {
    expect(computeHeadColliderFromPose(null, videoSize, stageSize)).toBeNull()
    expect(
      computeHeadColliderFromPose(makePose({ head: null }), videoSize, stageSize),
    ).toBeNull()
    expect(computeHeadColliderFromPose(makePose(), null, stageSize)).toBeNull()
    expect(
      computeHeadColliderFromPose(makePose(), videoSize, { width: 0, height: 540 }),
    ).toBeNull()
  })

  it('clamps head radius safely between min and stage-capped max bounds', () => {
    expect(clampHeadRadius(5, stageSize)).toBe(MIN_HEAD_RADIUS_PX)
    expect(clampHeadRadius(450, stageSize)).toBe(MAX_HEAD_RADIUS_PX)
    expect(clampHeadRadius(Number.NaN, stageSize)).toBe(MIN_HEAD_RADIUS_PX)

    // Smaller stage caps upper radius proportionally (22% of 200px height = 44px)
    expect(clampHeadRadius(90, { width: 400, height: 200 })).toBe(44)
  })

  it('derives clamped head circle from ears, single ear, shoulders, or nose fallback', () => {
    // 1) Both ears visible -> span 0.16 * 960 = 153.6px, radius clamped to MAX_HEAD_RADIUS_PX (95)
    const fromEars = computeHeadColliderFromPose(makePose(), videoSize, stageSize)
    expect(fromEars?.source).toBe('ears')
    expect(fromEars?.x).toBeCloseTo(480, 5)
    expect(fromEars?.radius).toBe(MAX_HEAD_RADIUS_PX)

    // Narrower ears -> unclamped proportional radius (0.08 * 960 * 0.62 = 47.616px)
    const narrower = computeHeadColliderFromPose(
      makePose({ leftEar: { x: 0.54, y: 0.35 }, rightEar: { x: 0.46, y: 0.35 } }),
      videoSize,
      stageSize,
    )
    expect(narrower?.source).toBe('ears')
    expect(narrower?.radius).toBeCloseTo(47.616, 3)

    // 2) Single ear fallback when other ear is occluded
    const singleEar = computeHeadColliderFromPose(
      makePose({ rightEar: null }),
      videoSize,
      stageSize,
    )
    expect(singleEar?.source).toBe('single-ear')
    expect(singleEar?.radius).toBeGreaterThanOrEqual(MIN_HEAD_RADIUS_PX)

    // 3) Shoulder span fallback when both ears are occluded
    const shouldersOnly = computeHeadColliderFromPose(
      makePose({ leftEar: null, rightEar: null }),
      videoSize,
      stageSize,
    )
    expect(shouldersOnly?.source).toBe('shoulders')
    expect(shouldersOnly?.radius).toBeCloseTo(0.3 * 960 * 0.24, 3)

    // 4) Nose-only fallback
    const noseOnly = computeHeadColliderFromPose(
      makePose({
        leftEar: null,
        rightEar: null,
        leftShoulder: null,
        rightShoulder: null,
      }),
      videoSize,
      stageSize,
    )
    expect(noseOnly?.source).toBe('nose-fallback')
    expect(noseOnly?.radius).toBeCloseTo(540 * FALLBACK_HEAD_RADIUS_RATIO, 3)
  })
})

describe('head collider Matter.js interaction and tracking loss cleanup', () => {
  it('collides falling shapes with active head proxy and lets them fall through when tracking is lost', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    // Mount head proxy near center (400, 260) with radius 50
    const proxy = world.syncHeadCollider({ x: 400, y: 260, radius: 50, source: 'ears' })
    expect(proxy).toEqual({ x: 400, y: 260, radius: 50, source: 'ears' })
    expect(world.getDiagnostics().hasHeadCollider).toBe(true)

    // Proxy stays invisible in normal visible body render list
    expect(
      world
        .getRenderBodies()
        .some((b) => b.label === 'pose-head-proxy'),
    ).toBe(false)

    // Spawn a horizontal open stroke bar directly above the head proxy
    const spawnedStroke = world.spawnStrokeBody({
      id: 'falling-bar',
      color: '#14b8a6',
      width: 12,
      points: [
        { x: 0.44, y: 0.2 },
        { x: 0.56, y: 0.2 },
      ],
    })
    expect(spawnedStroke).not.toBeNull()
    expect(spawnedStroke?.collisionCategory).toBe(PHYSICS_COLLISION_CATEGORY.STROKE)

    // Step until it hits the head circle: stroke should deflect/rest ABOVE y = 260
    let t = 0
    world.stepAtTimestamp(t)
    for (let i = 0; i < 60; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const blocked = world
      .getRenderBodies()
      .find((b) => b.sourceStrokeId === 'falling-bar')!
    expect(blocked.y).toBeLessThan(260)

    // Losing head tracking removes collider -> stroke resumes falling toward floor (y > 320)
    expect(world.syncHeadCollider(null)).toBeNull()
    expect(world.getDiagnostics().hasHeadCollider).toBe(false)
    expect(world.getHeadCollider()).toBeNull()

    for (let i = 0; i < 60; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const afterTrackingLost = world
      .getRenderBodies()
      .find((b) => b.sourceStrokeId === 'falling-bar')!
    expect(afterTrackingLost.y).toBeGreaterThan(320)

    world.dispose()
  })

  it('draws dashed debug outline ONLY when showHeadCollider toggle is enabled', () => {
    const createCanvasMock = () => {
      const arcCalls: Array<[number, number, number]> = []
      const dashCalls: number[][] = []
      const ctx = {
        setTransform: () => {},
        clearRect: () => {},
        save: () => {},
        restore: () => {},
        setLineDash: (pattern: number[]) => dashCalls.push(pattern),
        beginPath: () => {},
        arc: (x: number, y: number, r: number) => arcCalls.push([x, y, r]),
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
      return { canvas, arcCalls, dashCalls }
    }

    const baseOptions = {
      stageSize: { width: 800, height: 450 },
      videoDimensions: { width: 800, height: 450 },
      showCornerDots: false,
      showFingerDots: false,
      showPoseDots: false,
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
      headCollider: { x: 400, y: 200, radius: 55 },
    }

    const hidden = createCanvasMock()
    renderOverlayCanvas(hidden.canvas, { ...baseOptions, showHeadCollider: false })
    expect(hidden.arcCalls).toEqual([])
    expect(hidden.dashCalls).toEqual([])

    const visible = createCanvasMock()
    renderOverlayCanvas(visible.canvas, { ...baseOptions, showHeadCollider: true })
    expect(visible.dashCalls).toEqual([[6, 4]])
    expect(visible.arcCalls).toEqual([[400, 200, 55]])
  })
})
