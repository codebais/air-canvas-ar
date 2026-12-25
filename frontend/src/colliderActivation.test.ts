import Matter from 'matter-js'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COLLIDER_GRACE_MS,
  HAND_ACTIVATE_CONFIDENCE,
  HAND_HOLD_CONFIDENCE,
  createColliderActivationController,
} from './colliderActivation'
import {
  HAND_INDEX_MCP_INDEX,
  HAND_MIDDLE_MCP_INDEX,
  HAND_PINKY_MCP_INDEX,
  HAND_WRIST_INDEX,
} from './handCollider'
import { HAND_LANDMARK_COUNT, type TrackedHand } from './handLandmarks'
import type { PoseBodyLandmarks } from './poseLandmarks'
import {
  BODY_COLLIDER_COLLISION_FILTER,
  BODY_COLLIDER_GROUP,
  DEFAULT_PROXY_STALE_TIMEOUT_MS,
  PHYSICS_COLLISION_CATEGORY,
  createStagePhysicsWorld,
} from './stagePhysics'
import type { Point2D } from './videoGeometry'

const VIDEO_SIZE = { width: 960, height: 540 }
const STAGE_SIZE = { width: 960, height: 540 }

function makePose(overrides: Partial<PoseBodyLandmarks> = {}): PoseBodyLandmarks {
  return {
    head: { x: 0.5, y: 0.3 },
    leftEar: { x: 0.55, y: 0.3 },
    rightEar: { x: 0.45, y: 0.3 },
    leftShoulder: { x: 0.62, y: 0.45 },
    rightShoulder: { x: 0.38, y: 0.45 },
    leftElbow: { x: 0.68, y: 0.58 },
    rightElbow: { x: 0.32, y: 0.58 },
    leftWrist: { x: 0.72, y: 0.7 },
    rightWrist: { x: 0.28, y: 0.7 },
    ...overrides,
  }
}

function makeHand(
  confidence: number | null = 0.85,
  centerShift: Point2D = { x: 0, y: 0 },
): TrackedHand {
  const landmarks: Point2D[] = Array.from({ length: HAND_LANDMARK_COUNT }, () => ({
    x: 0.5 + centerShift.x,
    y: 0.65 + centerShift.y,
  }))
  landmarks[HAND_WRIST_INDEX] = { x: 0.5 + centerShift.x, y: 0.75 + centerShift.y }
  landmarks[HAND_INDEX_MCP_INDEX] = {
    x: 0.54 + centerShift.x,
    y: 0.62 + centerShift.y,
  }
  landmarks[HAND_MIDDLE_MCP_INDEX] = {
    x: 0.5 + centerShift.x,
    y: 0.6 + centerShift.y,
  }
  landmarks[HAND_PINKY_MCP_INDEX] = {
    x: 0.46 + centerShift.x,
    y: 0.62 + centerShift.y,
  }

  return {
    landmarks,
    thumbTip: { x: 0.56 + centerShift.x, y: 0.6 + centerShift.y },
    indexTip: { x: 0.52 + centerShift.x, y: 0.54 + centerShift.y },
    handedness: 'Right',
    confidence,
  }
}

describe('collision filters & physics vs tracking separation', () => {
  it('excludes body proxies from colliding with each other and with stage walls', () => {
    expect(BODY_COLLIDER_COLLISION_FILTER.group).toBe(BODY_COLLIDER_GROUP)
    expect(BODY_COLLIDER_GROUP).toBe(-1)

    // Proxy vs proxy never collides
    expect(
      Matter.Detector.canCollide(
        BODY_COLLIDER_COLLISION_FILTER,
        BODY_COLLIDER_COLLISION_FILTER,
      ),
    ).toBe(false)

    // Proxy vs static boundary never collides
    const boundaryFilter: Matter.ICollisionFilter = {
      category: PHYSICS_COLLISION_CATEGORY.BOUNDARY,
      mask:
        PHYSICS_COLLISION_CATEGORY.STROKE | PHYSICS_COLLISION_CATEGORY.TEST_BALL,
      group: 0,
    }
    expect(
      Matter.Detector.canCollide(BODY_COLLIDER_COLLISION_FILTER, boundaryFilter),
    ).toBe(false)

    // Proxy vs test ball and stroke CAN collide
    const ballFilter: Matter.ICollisionFilter = {
      category: PHYSICS_COLLISION_CATEGORY.TEST_BALL,
      mask:
        PHYSICS_COLLISION_CATEGORY.BOUNDARY |
        PHYSICS_COLLISION_CATEGORY.STROKE |
        PHYSICS_COLLISION_CATEGORY.TEST_BALL |
        PHYSICS_COLLISION_CATEGORY.BODY_COLLIDER,
      group: 0,
    }
    const strokeFilter: Matter.ICollisionFilter = {
      category: PHYSICS_COLLISION_CATEGORY.STROKE,
      mask:
        PHYSICS_COLLISION_CATEGORY.BOUNDARY |
        PHYSICS_COLLISION_CATEGORY.STROKE |
        PHYSICS_COLLISION_CATEGORY.TEST_BALL |
        PHYSICS_COLLISION_CATEGORY.BODY_COLLIDER,
      group: 0,
    }
    expect(
      Matter.Detector.canCollide(BODY_COLLIDER_COLLISION_FILTER, ballFilter),
    ).toBe(true)
    expect(
      Matter.Detector.canCollide(BODY_COLLIDER_COLLISION_FILTER, strokeFilter),
    ).toBe(true)
  })

  it('produces zero proxy-proxy jitter even when head, arms, and hand overlap', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    let t = 0
    world.stepAtTimestamp(t)

    // Place all proxies directly overlapping around (320, 240)
    world.queueMovingProxyTargets({
      head: { x: 320, y: 240, radius: 44, source: 'ears' },
      segments: [
        {
          id: 'shoulder-line',
          x: 320,
          y: 240,
          length: 140,
          thickness: 24,
          angle: 0,
        },
        {
          id: 'left-upper-arm',
          x: 320,
          y: 240,
          length: 110,
          thickness: 20,
          angle: 0.4,
        },
      ],
      hand: { x: 320, y: 240, width: 76, height: 42, angle: 0.2 },
    })

    for (let i = 0; i < 30; i += 1) {
      t += 17
      world.stepAtTimestamp(t)
    }

    expect(world.getHeadCollider()).toMatchObject({ x: 320, y: 240 })
    expect(world.getHandCollider()).toMatchObject({ x: 320, y: 240 })
    expect(world.getBodySegmentColliders()).toHaveLength(2)

    world.dispose()
  })

  it('keeps dynamic artwork bodies distinct from tracking colliders on clear and render snapshots', () => {
    const world = createStagePhysicsWorld({ width: 640, height: 480 })
    world.spawnBall({ position: { x: 200, y: 120 }, radius: 16 })
    world.spawnStrokeBody({
      id: 'stroke-1',
      color: '#14b8a6',
      width: 10,
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.25 },
      ],
    })
    world.syncHeadCollider({ x: 320, y: 200, radius: 40, source: 'ears' })
    world.syncHandCollider({ x: 420, y: 280, width: 68, height: 34, angle: 0 })

    // 4 walls + 2 dynamic objects in getRenderBodies(); zero body/hand colliders leaked
    expect(world.getRenderBodies()).toHaveLength(6)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(2)
    expect(world.getDiagnostics().trackingColliderCount).toBe(2)

    // clearDynamicBodies removes balls/strokes while preserving tracking colliders
    world.clearDynamicBodies()
    expect(world.getDiagnostics().dynamicBodyCount).toBe(0)
    expect(world.getDiagnostics().trackingColliderCount).toBe(2)
    expect(world.getHeadCollider()).not.toBeNull()
    expect(world.getHandCollider()).not.toBeNull()

    // clearTrackingColliders removes tracking colliders without touching newly spawned physics objects
    world.spawnBall({ position: { x: 220, y: 120 }, radius: 16 })
    world.clearTrackingColliders()
    expect(world.getDiagnostics().trackingColliderCount).toBe(0)
    expect(world.getDiagnostics().dynamicBodyCount).toBe(1)

    world.dispose()
  })
})

describe('collider activation rules, grace window, and stale removal', () => {
  it('enforces hand confidence hysteresis between activation and hold thresholds', () => {
    const controller = createColliderActivationController()
    const belowActivate = (HAND_ACTIVATE_CONFIDENCE + HAND_HOLD_CONFIDENCE) / 2

    // Weak initial confidence stays inactive
    const first = controller.step({
      pose: null,
      hand: makeHand(belowActivate),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 100,
    })
    expect(first.hand).toBeNull()
    expect(first.inGrace.hand).toBe(false)

    // High confidence activates hand collider
    const activated = controller.step({
      pose: null,
      hand: makeHand(HAND_ACTIVATE_CONFIDENCE),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 117,
    })
    expect(activated.hand).not.toBeNull()

    // Dipping into hysteresis band (>= 0.38) keeps collider active without grace
    const held = controller.step({
      pose: null,
      hand: makeHand(HAND_HOLD_CONFIDENCE + 0.02),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 134,
    })
    expect(held.hand).not.toBeNull()
    expect(held.inGrace.hand).toBe(false)

    // Dropping below hold threshold enters grace mode
    const inGrace = controller.step({
      pose: null,
      hand: makeHand(HAND_HOLD_CONFIDENCE - 0.1),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 151,
    })
    expect(inGrace.hand).not.toBeNull()
    expect(inGrace.inGrace.hand).toBe(true)
  })

  it('holds head, arm segments, and hand through brief dropouts and removes them once grace expires', () => {
    const controller = createColliderActivationController({
      graceMs: DEFAULT_COLLIDER_GRACE_MS,
    })

    const active = controller.step({
      pose: makePose(),
      hand: makeHand(0.9),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 1000,
    })
    expect(active.head).not.toBeNull()
    expect(active.segments).toHaveLength(5)
    expect(active.hand).not.toBeNull()

    // Drop leftWrist only for 60ms -> left-forearm enters grace while other 4 segments stay live
    const partialDrop = controller.step({
      pose: makePose({ leftWrist: null }),
      hand: null,
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 1060,
    })
    expect(partialDrop.segments).toHaveLength(5)
    expect(partialDrop.inGrace.segments).toEqual(['left-forearm'])
    expect(partialDrop.inGrace.hand).toBe(true)
    expect(partialDrop.hand).not.toBeNull()

    // Past 120ms grace (1000 -> 1140) -> left-forearm and hand expire cleanly, while head/shoulders remain
    const afterGrace = controller.step({
      pose: makePose({ leftWrist: null }),
      hand: null,
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 1140,
    })
    expect(afterGrace.head).not.toBeNull()
    expect(afterGrace.hand).toBeNull()
    expect(afterGrace.segments.map((s) => s.id)).not.toContain('left-forearm')
    expect(afterGrace.segments).toHaveLength(4)

    // Explicit reset clears everything immediately
    controller.reset()
    const afterReset = controller.step({
      pose: null,
      hand: null,
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 1157,
    })
    expect(afterReset.head).toBeNull()
    expect(afterReset.hand).toBeNull()
    expect(afterReset.segments).toEqual([])
  })

  it('suppresses sub-pixel webcam jitter with deadband and smooths genuine movement', () => {
    const controller = createColliderActivationController({
      deadbandPx: 1.5,
      smoothingAlpha: 0.5,
    })

    const initial = controller.step({
      pose: null,
      hand: makeHand(0.9, { x: 0, y: 0 }),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 0,
    })
    const baseX = initial.hand!.x
    const baseY = initial.hand!.y

    // Tiny 0.5px tremor stays deadbanded (zero position drift)
    const jittered = controller.step({
      pose: null,
      hand: makeHand(0.9, { x: 0.0005, y: 0.0005 }),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 17,
    })
    expect(jittered.hand?.x).toBe(baseX)
    expect(jittered.hand?.y).toBe(baseY)

    // Larger movement (~48px) blends toward the target via EMA smoothing
    const moved = controller.step({
      pose: null,
      hand: makeHand(0.9, { x: -0.05, y: 0 }),
      videoDimensions: VIDEO_SIZE,
      stageSize: STAGE_SIZE,
      nowMs: 34,
    })
    // Mirrored x shifts +48px; alpha 0.5 moves halfway (+24px)
    expect(moved.hand!.x - baseX).toBeCloseTo(24, 1)
  })

  it('evicts stale live colliders when timestamp advances without fresh tracking updates', () => {
    const world = createStagePhysicsWorld(
      { width: 640, height: 480 },
      { staleProxyTimeoutMs: DEFAULT_PROXY_STALE_TIMEOUT_MS },
    )
    let t = 100
    world.stepAtTimestamp(t)

    world.queueMovingProxyTargets(
      {
        head: { x: 320, y: 150, radius: 40, source: 'ears' },
        segments: [],
        hand: { x: 320, y: 280, width: 72, height: 34, angle: 0 },
      },
      t,
    )
    expect(world.getDiagnostics().trackingColliderCount).toBe(2)

    // Fresh update keeps colliders active within timeout
    t = 250
    world.queueMovingProxyTargets(
      {
        head: { x: 320, y: 150, radius: 40, source: 'ears' },
        segments: [],
        hand: { x: 320, y: 280, width: 72, height: 34, angle: 0 },
      },
      t,
    )
    world.stepAtTimestamp(t)
    expect(world.getDiagnostics().trackingColliderCount).toBe(2)

    // Advance > 250ms past last sync (t = 520 > 250 + 250) with no tracking update -> evicted
    world.stepAtTimestamp(520)
    expect(world.getDiagnostics().trackingColliderCount).toBe(0)
    expect(world.getDiagnostics().staleColliderRemovalCount).toBe(1)

    world.dispose()
  })

  it('supports slow catch/deflect across momentary flicker while documenting discrete-step tunneling', () => {
    // 1. Slow catch remains reliable even through an 85ms tracking blink
    const controller = createColliderActivationController()
    const world = createStagePhysicsWorld({ width: 960, height: 540 })
    const ball = world.spawnBall({ position: { x: 480, y: 260 }, radius: 18 })!

    let nowMs = 0
    world.stepAtTimestamp(nowMs)
    const hand = makeHand(0.9)

    for (let i = 0; i < 45; i += 1) {
      nowMs += 17
      // Simulate brief tracking dropout between frames 18 and 22 (85ms < 120ms grace)
      const isBlinking = i >= 18 && i <= 22
      const activated = controller.step({
        pose: null,
        hand: isBlinking ? null : hand,
        videoDimensions: VIDEO_SIZE,
        stageSize: STAGE_SIZE,
        nowMs,
      })
      world.queueMovingProxyTargets(
        { head: activated.head, segments: activated.segments, hand: activated.hand },
        nowMs,
      )
      world.stepAtTimestamp(nowMs)
    }

    const caughtBall = world.getRenderBodies().find((b) => b.id === ball.id)!
    // Hand center is at ~0.675 * 540 = 364.5px; ball stays supported above floor (height 540)
    expect(caughtBall.y).toBeLessThan(375)
    world.dispose()

    // 2. Documented limitation: extreme discrete speed (> barrier thickness per step) can tunnel
    const fastWorld = createStagePhysicsWorld({ width: 640, height: 480 })
    fastWorld.syncBodySegmentColliders([
      {
        id: 'left-forearm',
        x: 320,
        y: 260,
        length: 140,
        thickness: 10,
        angle: 0,
      },
    ])
    const bulletBall = fastWorld.spawnBall({
      position: { x: 320, y: 225 },
      radius: 8,
      initialVelocity: { x: 0, y: 75 },
    })!

    fastWorld.stepAtTimestamp(0)
    fastWorld.stepAtTimestamp(17)
    const afterTunnelStep = fastWorld
      .getRenderBodies()
      .find((b) => b.id === bulletBall.id)!
    // 75px/tick crosses right past 10px bar in a single discrete substep
    expect(afterTunnelStep.y).toBeGreaterThan(275)
    fastWorld.dispose()
  })
})
