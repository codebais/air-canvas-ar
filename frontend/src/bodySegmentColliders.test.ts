import { describe, expect, it } from 'vitest'
import {
  BODY_SEGMENT_WIDTH_BOUNDS,
  MIN_BODY_SEGMENT_LENGTH_PX,
  clampSegmentThickness,
  computeBodySegmentProxy,
  computeUpperBodySegmentsFromPose,
} from './bodySegmentColliders'
import { EMPTY_HAND_TRACKING_FRAME } from './handLandmarks'
import { renderOverlayCanvas } from './overlayRenderer'
import {
  EMPTY_POSE_TRACKING_FRAME,
  POSE_INDICES,
  POSE_LANDMARK_COUNT,
  extractPoseTrackingFrame,
  type PoseBodyLandmarks,
} from './poseLandmarks'
import type { PoseLandmarkerResult } from './poseTracker'
import {
  PHYSICS_COLLISION_CATEGORY,
  createStagePhysicsWorld,
} from './stagePhysics'

function makeUpperBodyPose(
  overrides: Partial<PoseBodyLandmarks> = {},
): PoseBodyLandmarks {
  return {
    head: { x: 0.5, y: 0.2 },
    leftEar: null,
    rightEar: null,
    leftShoulder: { x: 0.65, y: 0.45 },
    rightShoulder: { x: 0.35, y: 0.45 },
    leftElbow: { x: 0.78, y: 0.62 },
    rightElbow: { x: 0.22, y: 0.62 },
    leftWrist: { x: 0.85, y: 0.78 },
    rightWrist: { x: 0.15, y: 0.78 },
    ...overrides,
  }
}

describe('upper-body shoulder and arm boundary integration', () => {
  it('mounts static colliders for shoulders and arms, deflects falling shapes, and removes them on tracking loss', () => {
    const stageSize = { width: 800, height: 450 }
    const world = createStagePhysicsWorld(stageSize)

    const segments = computeUpperBodySegmentsFromPose(
      makeUpperBodyPose(),
      stageSize,
      stageSize,
    )
    expect(segments).toHaveLength(5)

    const active = world.syncBodySegmentColliders(segments)
    expect(active).toHaveLength(5)
    expect(world.getDiagnostics().bodySegmentCount).toBe(5)

    // Drop a ball directly above the horizontal shoulder bar (y ~ 202.5px)
    const spawned = world.spawnBall({
      position: { x: 400, y: 60 },
      radius: 18,
      restitution: 0.5,
    })
    expect(spawned?.collisionCategory).toBe(PHYSICS_COLLISION_CATEGORY.TEST_BALL)

    let t = 0
    world.stepAtTimestamp(t)
    for (let i = 0; i < 60; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const restingOnShoulders = world
      .getRenderBodies()
      .find((b) => b.label === 'stage-ball')!
    expect(restingOnShoulders.y).toBeLessThan(202.5)

    // Tracking loss removes all segment proxies so the ball falls through cleanly to floor
    expect(world.syncBodySegmentColliders([])).toEqual([])
    expect(world.getDiagnostics().bodySegmentCount).toBe(0)

    for (let i = 0; i < 60; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    const afterTrackingLost = world
      .getRenderBodies()
      .find((b) => b.label === 'stage-ball')!
    expect(afterTrackingLost.y).toBeGreaterThan(260)

    world.dispose()
  })

  it('updates rectangle positions, angles, and rebuilt dimensions cleanly across tracked frames', () => {
    const world = createStagePhysicsWorld({ width: 800, height: 450 })

    const initial = world.syncBodySegmentColliders([
      {
        id: 'left-forearm',
        x: 300,
        y: 200,
        length: 100,
        thickness: 18,
        angle: 0,
      },
    ])
    expect(initial).toHaveLength(1)
    expect(initial[0]).toEqual({
      id: 'left-forearm',
      x: 300,
      y: 200,
      width: 100,
      height: 18,
      angle: 0,
    })

    // Minor rotation/translation within rebuild threshold keeps smooth transform sync
    const rotated = world.syncBodySegmentColliders([
      {
        id: 'left-forearm',
        x: 310,
        y: 215,
        length: 101,
        thickness: 18,
        angle: Math.PI / 4,
      },
    ])
    expect(rotated[0].x).toBe(310)
    expect(rotated[0].y).toBe(215)
    expect(rotated[0].angle).toBeCloseTo(Math.PI / 4, 10)

    // Foreshortening arm by > 3px rebuilds rectangle cleanly at updated dimensions
    const foreshortened = world.syncBodySegmentColliders([
      {
        id: 'left-forearm',
        x: 320,
        y: 220,
        length: 65,
        thickness: 12,
        angle: Math.PI / 3,
      },
    ])
    expect(foreshortened[0]).toEqual({
      id: 'left-forearm',
      x: 320,
      y: 220,
      width: 65,
      height: 12,
      angle: Math.PI / 3,
    })

    world.dispose()
  })
})

describe('segment geometry math, width clamping, confidence gates, and debug alignment', () => {
  it('computes midpoint, length, and atan2 angles accurately across orientations', () => {
    const horizontal = computeBodySegmentProxy(
      'shoulder-line',
      { x: 100, y: 200 },
      { x: 300, y: 200 },
    )
    expect(horizontal).toMatchObject({
      id: 'shoulder-line',
      x: 200,
      y: 200,
      length: 200,
      thickness: 32, // 200 * 0.16 = 32 within [14, 38]
      angle: 0,
    })

    const verticalDown = computeBodySegmentProxy(
      'left-upper-arm',
      { x: 150, y: 100 },
      { x: 150, y: 220 },
    )
    expect(verticalDown?.x).toBe(150)
    expect(verticalDown?.y).toBe(160)
    expect(verticalDown?.length).toBe(120)
    expect(verticalDown?.angle).toBeCloseTo(Math.PI / 2, 10)

    const diagonalUpLeft = computeBodySegmentProxy(
      'right-forearm',
      { x: 200, y: 200 },
      { x: 100, y: 100 },
    )
    expect(diagonalUpLeft?.x).toBe(150)
    expect(diagonalUpLeft?.y).toBe(150)
    expect(diagonalUpLeft?.angle).toBeCloseTo((-3 * Math.PI) / 4, 10)
  })

  it('clamps thickness bounds and rejects degenerate short or non-finite segments', () => {
    const forearmBounds = BODY_SEGMENT_WIDTH_BOUNDS['left-forearm']
    expect(clampSegmentThickness(2, forearmBounds)).toBe(forearmBounds.min)
    expect(clampSegmentThickness(999, forearmBounds)).toBe(forearmBounds.max)
    expect(clampSegmentThickness(Number.NaN, forearmBounds)).toBe(
      forearmBounds.min,
    )

    // Too short (< MIN_BODY_SEGMENT_LENGTH_PX = 8) or non-finite -> null
    expect(
      computeBodySegmentProxy(
        'left-forearm',
        { x: 100, y: 100 },
        { x: 100 + MIN_BODY_SEGMENT_LENGTH_PX - 1, y: 100 },
      ),
    ).toBeNull()
    expect(
      computeBodySegmentProxy(
        'left-forearm',
        { x: Number.NaN, y: 100 },
        { x: 150, y: 100 },
      ),
    ).toBeNull()

    // Short valid segment hits minimum clamped thickness, long shoulder hits maximum clamped thickness
    const shortArm = computeBodySegmentProxy(
      'left-upper-arm',
      { x: 100, y: 100 },
      { x: 120, y: 100 },
    )
    expect(shortArm?.thickness).toBe(
      BODY_SEGMENT_WIDTH_BOUNDS['left-upper-arm'].min,
    )

    const wideShoulders = computeBodySegmentProxy(
      'shoulder-line',
      { x: 100, y: 100 },
      { x: 700, y: 100 },
    )
    expect(wideShoulders?.thickness).toBe(
      BODY_SEGMENT_WIDTH_BOUNDS['shoulder-line'].max,
    )
  })

  it('omits low-confidence or missing limbs cleanly, includes no torso proxy, and clears on tracking loss', () => {
    const rawLandmarks = Array.from({ length: POSE_LANDMARK_COUNT }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
      presence: 0.95,
    }))
    rawLandmarks[POSE_INDICES.leftShoulder] = { x: 0.65, y: 0.4, z: 0, visibility: 0.9, presence: 0.95 }
    rawLandmarks[POSE_INDICES.rightShoulder] = { x: 0.35, y: 0.4, z: 0, visibility: 0.9, presence: 0.95 }
    rawLandmarks[POSE_INDICES.leftElbow] = { x: 0.78, y: 0.58, z: 0, visibility: 0.9, presence: 0.95 }
    rawLandmarks[POSE_INDICES.rightElbow] = { x: 0.22, y: 0.58, z: 0, visibility: 0.9, presence: 0.95 }
    // Left wrist fails confidence gate; right wrist stays visible
    rawLandmarks[POSE_INDICES.leftWrist] = { x: 0.85, y: 0.75, z: 0, visibility: 0.2, presence: 0.95 }
    rawLandmarks[POSE_INDICES.rightWrist] = { x: 0.15, y: 0.75, z: 0, visibility: 0.9, presence: 0.95 }

    const result: PoseLandmarkerResult = {
      landmarks: [rawLandmarks],
      worldLandmarks: [],
      close: () => {},
    }

    const poseFrame = extractPoseTrackingFrame(result)
    const segments = computeUpperBodySegmentsFromPose(
      poseFrame.pose,
      { width: 800, height: 450 },
      { width: 800, height: 450 },
    )

    const ids = segments.map((s) => s.id)
    expect(ids).toEqual([
      'shoulder-line',
      'left-upper-arm',
      'right-upper-arm',
      'right-forearm',
    ])
    expect(ids).not.toContain('left-forearm')
    expect(ids.some((id) => id.includes('torso'))).toBe(false)

    // Tracking loss or null inputs clear all segments immediately
    expect(
      computeUpperBodySegmentsFromPose(
        null,
        { width: 800, height: 450 },
        { width: 800, height: 450 },
      ),
    ).toEqual([])
    expect(
      computeUpperBodySegmentsFromPose(poseFrame.pose, null, {
        width: 800,
        height: 450,
      }),
    ).toEqual([])
  })

  it('draws aligned debug rectangles on Canvas 2D only when showBodyColliders is enabled and segments exist', () => {
    const createCanvasMock = () => {
      const calls: string[] = []
      const ctx = {
        setTransform: () => {},
        clearRect: () => {},
        save: () => calls.push('save'),
        restore: () => calls.push('restore'),
        translate: (x: number, y: number) => calls.push(`translate:${x},${y}`),
        rotate: (angle: number) => calls.push(`rotate:${angle.toFixed(2)}`),
        setLineDash: (pattern: number[]) =>
          calls.push(`dash:${pattern.join(',')}`),
        strokeRect: (x: number, y: number, w: number, h: number) =>
          calls.push(`strokeRect:${x},${y},${w},${h}`),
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
      return { canvas, calls }
    }

    const activeSegments = [
      {
        id: 'right-upper-arm' as const,
        x: 240,
        y: 180,
        width: 90,
        height: 20,
        angle: 0.5,
      },
    ]

    const hidden = createCanvasMock()
    renderOverlayCanvas(hidden.canvas, {
      stageSize: { width: 800, height: 450 },
      videoDimensions: { width: 800, height: 450 },
      showCornerDots: false,
      showFingerDots: false,
      showPoseDots: false,
      showBodyColliders: false,
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
      bodySegmentColliders: activeSegments,
    })
    expect(hidden.calls).toEqual([])

    const shown = createCanvasMock()
    renderOverlayCanvas(shown.canvas, {
      stageSize: { width: 800, height: 450 },
      videoDimensions: { width: 800, height: 450 },
      showCornerDots: false,
      showFingerDots: false,
      showPoseDots: false,
      showBodyColliders: true,
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
      bodySegmentColliders: activeSegments,
    })
    expect(shown.calls).toEqual([
      'save',
      'dash:6,4',
      'save',
      'translate:240,180',
      'rotate:0.50',
      'strokeRect:-45,-10,90,20',
      'restore',
      'restore',
    ])

    // Disappear completely when segments drop on tracking loss
    const lost = createCanvasMock()
    renderOverlayCanvas(lost.canvas, {
      stageSize: { width: 800, height: 450 },
      videoDimensions: { width: 800, height: 450 },
      showCornerDots: false,
      showFingerDots: false,
      showPoseDots: false,
      showBodyColliders: true,
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
      bodySegmentColliders: [],
    })
    expect(lost.calls).toEqual([])
  })
})
