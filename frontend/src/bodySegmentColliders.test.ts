import { describe, expect, it } from 'vitest'
import { computeUpperBodySegmentsFromPose } from './bodySegmentColliders'
import type { PoseBodyLandmarks } from './poseLandmarks'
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
})
