import Matter from 'matter-js'
import type { BodySegmentId } from './bodySegmentColliders'
import {
  createNormalizedStrokePhysicsBody,
  type ClosedShapeBodyOptions,
  type ShapeClassification,
} from './closedShapePhysics'
import type { HeadRadiusSource } from './headCollider'
import { type CompoundSubPart } from './strokePhysicsBody'
import type { StrokePath } from './strokeRenderer'
import { getContainedVideoRect, type Point2D, type Size2D } from './videoGeometry'

export const FIXED_TIMESTEP_MS = 1000 / 60
export const MAX_FRAME_DELTA_MS = 50
export const MAX_SUBSTEPS_PER_FRAME = 4
export const DEFAULT_STAGE_GRAVITY_Y = 1
export const DEFAULT_STAGE_BALL_RADIUS = 20
export const STAGE_BOUNDARY_THICKNESS = 48
export const STAGE_BOUNDARY_INSET = 6
export const STAGE_RESIZE_POLICY = 'rebuild-and-reset' as const
export const DEFAULT_MAX_DYNAMIC_BODIES = 30
export const DEFAULT_MAX_WORLD_PARTS = 400
export const DEFAULT_MAX_PROXY_STEP_DISPLACEMENT_PX = 10
export const DEFAULT_MAX_PROXY_STEP_ANGLE_RAD = 0.18
export const DEFAULT_MAX_PROXY_TELEPORT_DISTANCE_PX = 140
export const PROXY_JITTER_DEADBAND_PX = 0.6
export const PROXY_ANGLE_DEADBAND_RAD = 0.008
export const DEFAULT_PROXY_STALE_TIMEOUT_MS = 250
export const DEFAULT_POSITION_ITERATIONS = 8
export const DEFAULT_VELOCITY_ITERATIONS = 6
export const BODY_COLLIDER_GROUP = -1

export interface StageWorldOptions {
  maxDynamicBodies?: number
  maxWorldParts?: number
  maxProxyStepDisplacementPx?: number
  maxProxyStepAngleRad?: number
  maxProxyTeleportDistancePx?: number
  staleProxyTimeoutMs?: number
}

export const PHYSICS_COLLISION_CATEGORY = {
  BOUNDARY: 0x0001,
  STROKE: 0x0002,
  TEST_BALL: 0x0004,
  BODY_COLLIDER: 0x0008,
} as const

// Negative group prevents proxy-proxy overlap checks; mask restricts contact to dynamic objects.
export const BODY_COLLIDER_COLLISION_FILTER: Matter.ICollisionFilter = {
  category: PHYSICS_COLLISION_CATEGORY.BODY_COLLIDER,
  mask:
    PHYSICS_COLLISION_CATEGORY.STROKE | PHYSICS_COLLISION_CATEGORY.TEST_BALL,
  group: BODY_COLLIDER_GROUP,
}

export interface HeadColliderInput {
  x: number
  y: number
  radius: number
  source?: HeadRadiusSource
}

export interface HeadColliderSnapshot {
  x: number
  y: number
  radius: number
  source?: HeadRadiusSource
}

export interface BodySegmentColliderInput {
  id: BodySegmentId
  x: number
  y: number
  length: number
  thickness: number
  angle: number
}

export interface BodySegmentColliderSnapshot {
  id: BodySegmentId
  x: number
  y: number
  width: number
  height: number
  angle: number
}

export interface HandColliderInput {
  x: number
  y: number
  width: number
  height: number
  angle: number
  handedness?: string
}

export interface HandColliderSnapshot {
  x: number
  y: number
  width: number
  height: number
  angle: number
  handedness?: string
}

export interface MovingProxyTargetsInput {
  head: HeadColliderInput | null
  segments: readonly BodySegmentColliderInput[]
  hand: HandColliderInput | null
}

function applyCollisionFilter(
  body: Matter.Body,
  filter: Matter.ICollisionFilter,
): void {
  body.collisionFilter = { ...filter }
  for (const part of body.parts) {
    part.collisionFilter = { ...filter }
  }
}

function normalizeAngleDelta(delta: number): number {
  let wrapped = (delta + Math.PI) % (Math.PI * 2)
  if (wrapped < 0) {
    wrapped += Math.PI * 2
  }
  return wrapped - Math.PI
}

// @types/matter-js omits the 3rd updateVelocity?: boolean argument supported by matter-js runtime.
const setBodyPosition = Matter.Body.setPosition as (
  body: Matter.Body,
  position: Matter.Vector,
  updateVelocity?: boolean,
) => void

const setBodyAngle = Matter.Body.setAngle as (
  body: Matter.Body,
  angle: number,
  updateVelocity?: boolean,
) => void

interface KinematicLimits {
  maxStepDisplacementPx: number
  maxStepAngleRad: number
  maxTeleportDistancePx: number
}

interface KinematicStepOutcome {
  reachedTarget: boolean
  wasStepClamped: boolean
  wasTeleportConstrained: boolean
}

function advanceKinematicBodyTowards(
  body: Matter.Body,
  targetX: number,
  targetY: number,
  targetAngle: number | null,
  remainingSteps: number,
  limits: KinematicLimits,
): KinematicStepOutcome {
  const dx = targetX - body.position.x
  const dy = targetY - body.position.y
  const totalDistance = Math.hypot(dx, dy)
  const rawAngleDelta =
    targetAngle !== null ? normalizeAngleDelta(targetAngle - body.angle) : 0

  if (
    totalDistance < PROXY_JITTER_DEADBAND_PX &&
    Math.abs(rawAngleDelta) < PROXY_ANGLE_DEADBAND_RAD
  ) {
    zeroBodyMotion(body)
    return {
      reachedTarget: true,
      wasStepClamped: false,
      wasTeleportConstrained: false,
    }
  }

  // Sudden large tracking jumps snap directly without injecting teleport velocity.
  if (totalDistance > limits.maxTeleportDistancePx) {
    setBodyPosition(body, { x: targetX, y: targetY }, false)
    if (targetAngle !== null) {
      setBodyAngle(body, targetAngle, false)
    }
    zeroBodyMotion(body)
    return {
      reachedTarget: true,
      wasStepClamped: false,
      wasTeleportConstrained: true,
    }
  }

  const stepFraction = remainingSteps <= 1 ? 1 : 1 / remainingSteps
  let stepDx = dx * stepFraction
  let stepDy = dy * stepFraction
  const stepDistance = Math.hypot(stepDx, stepDy)
  const linearClamped = stepDistance > limits.maxStepDisplacementPx + 1e-6

  if (linearClamped && stepDistance > 0) {
    const scale = limits.maxStepDisplacementPx / stepDistance
    stepDx *= scale
    stepDy *= scale
  }

  const nextX =
    !linearClamped && remainingSteps <= 1 ? targetX : body.position.x + stepDx
  const nextY =
    !linearClamped && remainingSteps <= 1 ? targetY : body.position.y + stepDy
  setBodyPosition(body, { x: nextX, y: nextY }, true)

  let angleClamped = false
  if (targetAngle !== null) {
    let stepAngle = rawAngleDelta * stepFraction
    if (Math.abs(stepAngle) > limits.maxStepAngleRad + 1e-6) {
      stepAngle = Math.sign(stepAngle) * limits.maxStepAngleRad
      angleClamped = true
    }

    const nextAngle =
      !angleClamped && remainingSteps <= 1
        ? targetAngle
        : body.angle + stepAngle
    setBodyAngle(body, nextAngle, true)
  }

  const remainingLinear = Math.hypot(
    targetX - body.position.x,
    targetY - body.position.y,
  )
  const remainingAngular =
    targetAngle !== null
      ? Math.abs(normalizeAngleDelta(targetAngle - body.angle))
      : 0

  return {
    reachedTarget: remainingLinear <= 0.01 && remainingAngular <= 0.001,
    wasStepClamped: linearClamped || angleClamped,
    wasTeleportConstrained: false,
  }
}

function createConfiguredEngine(): Matter.Engine {
  return Matter.Engine.create({
    gravity: { x: 0, y: DEFAULT_STAGE_GRAVITY_Y },
    positionIterations: DEFAULT_POSITION_ITERATIONS,
    velocityIterations: DEFAULT_VELOCITY_ITERATIONS,
  })
}

function zeroBodyMotion(body: Matter.Body): void {
  if (
    body.velocity.x !== 0 ||
    body.velocity.y !== 0 ||
    body.angularVelocity !== 0
  ) {
    Matter.Body.setVelocity(body, { x: 0, y: 0 })
    Matter.Body.setAngularVelocity(body, 0)
  }
}

/**
 * Matter.Engine.update rotates compound part positions and vertices without updating
 * sub-part `.angle`; derive live rectangle angle from rotated vertices instead.
 */
function getCompoundPartWorldAngle(part: CompoundSubPart): number {
  if (part.kind === 'rectangle' && part.body.vertices.length >= 2) {
    const v0 = part.body.vertices[0]
    const v1 = part.body.vertices[1]
    return Math.atan2(v1.y - v0.y, v1.x - v0.x)
  }

  return part.body.angle
}

export interface FixedTimestepStepResult {
  frameDeltaMs: number
  stepsToRun: number
  nextAccumulatorMs: number
  nextTimestampMs: number
  wasCapped: boolean
}

export interface PhysicsBodyPartSnapshot {
  kind: 'circle' | 'rectangle'
  x: number
  y: number
  angle: number
  radius?: number
  width?: number
  height?: number
}

export interface PhysicsBodyRenderSnapshot {
  id: number
  label: string
  kind: 'circle' | 'rectangle' | 'compound' | 'polygon'
  x: number
  y: number
  angle: number
  radius?: number
  width?: number
  height?: number
  parts?: PhysicsBodyPartSnapshot[]
  localVertices?: Point2D[]
  strokeWidth?: number
  sourceStrokeId?: string
  collisionCategory?: number
  shapeClassification?: ShapeClassification
  rawVertexCount?: number
  simplifiedVertexCount?: number
  fillColor: string
  strokeColor: string
  isStatic: boolean
}

export interface StagePhysicsDiagnostics {
  bodyCount: number
  dynamicBodyCount: number
  dynamicPartCount: number
  staticBodyCount: number
  maxDynamicBodies: number
  maxWorldParts: number
  evictedBodyCount: number
  totalSubsteps: number
  cappedFrameCount: number
  resizeCount: number
  hasHeadCollider: boolean
  bodySegmentCount: number
  hasHandCollider: boolean
  trackingColliderCount: number
  clampedStepCount: number
  constrainedJumpCount: number
  staleColliderRemovalCount: number
  undoStackCount: number
  isPaused: boolean
  lastFrameDeltaMs: number
  stageSize: Size2D
}

export interface UndoStrokeBodyResult {
  undone: boolean
  removedBody: PhysicsBodyRenderSnapshot | null
  skippedStaleIds: number
  remainingUndoCount: number
}

export interface SpawnBallOptions {
  position?: Point2D
  initialVelocity?: Point2D
  radius?: number
  restitution?: number
  friction?: number
  fillColor?: string
}

interface TrackedBodyMeta {
  id: number
  kind: 'circle' | 'rectangle' | 'compound' | 'polygon'
  body: Matter.Body
  radius?: number
  width?: number
  height?: number
  parts?: readonly CompoundSubPart[]
  localVertices?: Point2D[]
  strokeWidth?: number
  sourceStrokeId?: string
  collisionCategory?: number
  shapeClassification?: ShapeClassification
  rawVertexCount?: number
  simplifiedVertexCount?: number
  fillColor: string
  strokeColor: string
}

/**
 * Computes fixed-size Matter.js steps for an animation frame while capping huge
 * deltas (such as returning from a background browser tab).
 */
export function computeFixedTimestepSteps(
  lastTimestampMs: number | null,
  nowMs: number,
  accumulatorMs: number,
  options: {
    fixedStepMs?: number
    maxDeltaMs?: number
    maxSubsteps?: number
  } = {},
): FixedTimestepStepResult {
  const fixedStepMs = options.fixedStepMs ?? FIXED_TIMESTEP_MS
  const maxDeltaMs = options.maxDeltaMs ?? MAX_FRAME_DELTA_MS
  const maxSubsteps = options.maxSubsteps ?? MAX_SUBSTEPS_PER_FRAME

  if (!Number.isFinite(nowMs)) {
    return {
      frameDeltaMs: 0,
      stepsToRun: 0,
      nextAccumulatorMs: accumulatorMs,
      nextTimestampMs: lastTimestampMs ?? 0,
      wasCapped: false,
    }
  }

  if (lastTimestampMs === null || !Number.isFinite(lastTimestampMs)) {
    return {
      frameDeltaMs: 0,
      stepsToRun: 0,
      nextAccumulatorMs: 0,
      nextTimestampMs: nowMs,
      wasCapped: false,
    }
  }

  const rawDeltaMs = Math.max(0, nowMs - lastTimestampMs)
  const wasCapped = rawDeltaMs > maxDeltaMs
  const frameDeltaMs = wasCapped ? maxDeltaMs : rawDeltaMs

  let nextAccumulatorMs = Math.max(0, accumulatorMs) + frameDeltaMs
  let stepsToRun = 0

  while (nextAccumulatorMs >= fixedStepMs && stepsToRun < maxSubsteps) {
    nextAccumulatorMs -= fixedStepMs
    stepsToRun += 1
  }

  if (stepsToRun >= maxSubsteps && nextAccumulatorMs >= fixedStepMs) {
    nextAccumulatorMs = 0
  }

  return {
    frameDeltaMs,
    stepsToRun,
    nextAccumulatorMs,
    nextTimestampMs: nowMs,
    wasCapped,
  }
}

export function getVideoAlignedSpawnPoint(
  stageSize: Size2D,
  videoDimensions: Size2D | null,
  offsetFromTop = 36,
): Point2D | null {
  if (
    !Number.isFinite(stageSize.width) ||
    !Number.isFinite(stageSize.height) ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return null
  }

  if (videoDimensions) {
    const rect = getContainedVideoRect(videoDimensions, stageSize)
    if (rect) {
      return {
        x: rect.x + rect.width / 2,
        y: rect.y + Math.min(offsetFromTop, rect.height * 0.25),
      }
    }
  }

  return {
    x: stageSize.width / 2,
    y: Math.min(offsetFromTop, stageSize.height * 0.25),
  }
}

export function createStagePhysicsWorld(
  initialStageSize: Size2D,
  worldOptions: StageWorldOptions = {},
) {
  let stageSize: Size2D = {
    width: Math.max(1, Math.round(initialStageSize.width)),
    height: Math.max(1, Math.round(initialStageSize.height)),
  }

  const maxDynamicBodies =
    worldOptions.maxDynamicBodies !== undefined &&
    Number.isFinite(worldOptions.maxDynamicBodies) &&
    worldOptions.maxDynamicBodies >= 1
      ? Math.floor(worldOptions.maxDynamicBodies)
      : DEFAULT_MAX_DYNAMIC_BODIES

  const maxWorldParts =
    worldOptions.maxWorldParts !== undefined &&
    Number.isFinite(worldOptions.maxWorldParts) &&
    worldOptions.maxWorldParts >= 1
      ? Math.floor(worldOptions.maxWorldParts)
      : DEFAULT_MAX_WORLD_PARTS

  const kinematicLimits: KinematicLimits = {
    maxStepDisplacementPx:
      worldOptions.maxProxyStepDisplacementPx !== undefined &&
      Number.isFinite(worldOptions.maxProxyStepDisplacementPx) &&
      worldOptions.maxProxyStepDisplacementPx > 0
        ? worldOptions.maxProxyStepDisplacementPx
        : DEFAULT_MAX_PROXY_STEP_DISPLACEMENT_PX,
    maxStepAngleRad:
      worldOptions.maxProxyStepAngleRad !== undefined &&
      Number.isFinite(worldOptions.maxProxyStepAngleRad) &&
      worldOptions.maxProxyStepAngleRad > 0
        ? worldOptions.maxProxyStepAngleRad
        : DEFAULT_MAX_PROXY_STEP_ANGLE_RAD,
    maxTeleportDistancePx:
      worldOptions.maxProxyTeleportDistancePx !== undefined &&
      Number.isFinite(worldOptions.maxProxyTeleportDistancePx) &&
      worldOptions.maxProxyTeleportDistancePx > 0
        ? worldOptions.maxProxyTeleportDistancePx
        : DEFAULT_MAX_PROXY_TELEPORT_DISTANCE_PX,
  }

  const staleProxyTimeoutMs =
    worldOptions.staleProxyTimeoutMs !== undefined &&
    Number.isFinite(worldOptions.staleProxyTimeoutMs) &&
    worldOptions.staleProxyTimeoutMs >= 0
      ? worldOptions.staleProxyTimeoutMs
      : DEFAULT_PROXY_STALE_TIMEOUT_MS

  let engine = createConfiguredEngine()

  const trackedBodies = new Map<number, TrackedBodyMeta>()
  const strokeUndoStack: number[] = []
  let headProxyBody: Matter.Body | null = null
  let headProxyRadius = 0
  let headProxySource: HeadRadiusSource | undefined
  const bodySegments = new Map<
    BodySegmentId,
    { body: Matter.Body; width: number; height: number }
  >()
  let handProxyBody: Matter.Body | null = null
  let handProxyWidth = 0
  let handProxyHeight = 0
  let handProxyHandedness: string | undefined
  let queuedHeadTarget: HeadColliderInput | null = null
  const queuedSegmentTargets = new Map<BodySegmentId, BodySegmentColliderInput>()
  let queuedHandTarget: HandColliderInput | null = null
  let lastTimestampMs: number | null = null
  let accumulatorMs = 0
  let totalSubsteps = 0
  let cappedFrameCount = 0
  let evictedBodyCount = 0
  let clampedStepCount = 0
  let constrainedJumpCount = 0
  let staleColliderRemovalCount = 0
  let lastProxySyncMs: number | null = null
  let resizeCount = 0
  let lastFrameDeltaMs = 0
  let paused = false
  let disposed = false

  const countMetaParts = (meta: TrackedBodyMeta): number => {
    if (meta.kind === 'compound' && meta.parts) {
      return meta.parts.length
    }
    return 1
  }

  const ensureDynamicCapacity = (incomingPartCount: number): boolean => {
    if (incomingPartCount > maxWorldParts) {
      return false
    }

    let dynamicCount = 0
    let dynamicParts = 0
    for (const meta of trackedBodies.values()) {
      if (!meta.body.isStatic) {
        dynamicCount += 1
        dynamicParts += countMetaParts(meta)
      }
    }

    // Evict oldest dynamic objects FIFO until both body count and total parts fit.
    while (
      dynamicCount >= maxDynamicBodies ||
      dynamicParts + incomingPartCount > maxWorldParts
    ) {
      let oldestEntry: [number, TrackedBodyMeta] | null = null
      for (const entry of trackedBodies.entries()) {
        if (!entry[1].body.isStatic) {
          oldestEntry = entry
          break
        }
      }

      if (!oldestEntry) {
        return false
      }

      const [oldestId, oldestMeta] = oldestEntry
      Matter.Composite.remove(engine.world, oldestMeta.body)
      trackedBodies.delete(oldestId)
      dynamicCount -= 1
      dynamicParts -= countMetaParts(oldestMeta)
      evictedBodyCount += 1
    }

    return true
  }

  const registerBody = (meta: TrackedBodyMeta): void => {
    trackedBodies.set(meta.id, meta)
    Matter.Composite.add(engine.world, meta.body)
  }

  const addStageBoundaries = (size: Size2D): void => {
    const t = STAGE_BOUNDARY_THICKNESS
    const inset = STAGE_BOUNDARY_INSET
    const wallCommon = {
      isStatic: true,
      restitution: 0.55,
      friction: 0.2,
      collisionFilter: {
        category: PHYSICS_COLLISION_CATEGORY.BOUNDARY,
        mask:
          PHYSICS_COLLISION_CATEGORY.STROKE |
          PHYSICS_COLLISION_CATEGORY.TEST_BALL,
        group: 0,
      },
    }
    const boundarySpecs: Array<{
      label: string
      x: number
      y: number
      width: number
      height: number
    }> = [
      {
        label: 'stage-wall-floor',
        x: size.width / 2,
        y: size.height - inset + t / 2,
        width: size.width + t * 2,
        height: t,
      },
      {
        label: 'stage-wall-left',
        x: inset - t / 2,
        y: size.height / 2,
        width: t,
        height: size.height + t * 2,
      },
      {
        label: 'stage-wall-right',
        x: size.width - inset + t / 2,
        y: size.height / 2,
        width: t,
        height: size.height + t * 2,
      },
      {
        label: 'stage-wall-ceiling',
        x: size.width / 2,
        y: -t / 2,
        width: size.width + t * 2,
        height: t,
      },
    ]

    for (const spec of boundarySpecs) {
      const body = Matter.Bodies.rectangle(
        spec.x,
        spec.y,
        spec.width,
        spec.height,
        {
          ...wallCommon,
          label: spec.label,
        },
      )
      registerBody({
        id: body.id,
        kind: 'rectangle',
        body,
        width: spec.width,
        height: spec.height,
        collisionCategory: PHYSICS_COLLISION_CATEGORY.BOUNDARY,
        fillColor: 'rgba(15, 23, 42, 0.38)',
        strokeColor: 'rgba(255, 255, 255, 0.35)',
      })
    }
  }

  addStageBoundaries(stageSize)

  const spawnBall = (options: SpawnBallOptions = {}): PhysicsBodyRenderSnapshot | null => {
    if (disposed) {
      return null
    }

    const radius =
      options.radius !== undefined && Number.isFinite(options.radius) && options.radius > 2
        ? options.radius
        : DEFAULT_STAGE_BALL_RADIUS
    const pos = options.position ?? {
      x: stageSize.width / 2,
      y: Math.min(40, stageSize.height * 0.25),
    }

    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
      return null
    }

    if (!ensureDynamicCapacity(1)) {
      return null
    }

    const fillColor = options.fillColor ?? '#f97316'
    const body = Matter.Bodies.circle(pos.x, pos.y, radius, {
      restitution: options.restitution ?? 0.72,
      friction: options.friction ?? 0.1,
      frictionAir: 0.004,
      label: 'stage-ball',
      collisionFilter: {
        category: PHYSICS_COLLISION_CATEGORY.TEST_BALL,
        mask:
          PHYSICS_COLLISION_CATEGORY.BOUNDARY |
          PHYSICS_COLLISION_CATEGORY.STROKE |
          PHYSICS_COLLISION_CATEGORY.TEST_BALL |
          PHYSICS_COLLISION_CATEGORY.BODY_COLLIDER,
        group: 0,
      },
    })

    if (
      options.initialVelocity &&
      Number.isFinite(options.initialVelocity.x) &&
      Number.isFinite(options.initialVelocity.y)
    ) {
      Matter.Body.setVelocity(body, {
        x: options.initialVelocity.x,
        y: options.initialVelocity.y,
      })
    }

    const meta: TrackedBodyMeta = {
      id: body.id,
      kind: 'circle',
      body,
      radius,
      collisionCategory: PHYSICS_COLLISION_CATEGORY.TEST_BALL,
      fillColor,
      strokeColor: '#ffffff',
    }
    registerBody(meta)

    return toRenderSnapshot(meta)
  }

  const toRenderSnapshot = (meta: TrackedBodyMeta): PhysicsBodyRenderSnapshot => {
    if (meta.kind === 'compound' && meta.parts) {
      return {
        id: meta.id,
        label: meta.body.label,
        kind: 'compound',
        x: meta.body.position.x,
        y: meta.body.position.y,
        angle: meta.body.angle,
        parts: meta.parts.map((part) => ({
          kind: part.kind,
          x: part.body.position.x,
          y: part.body.position.y,
          angle: getCompoundPartWorldAngle(part),
          radius: part.radius,
          width: part.width,
          height: part.height,
        })),
        sourceStrokeId: meta.sourceStrokeId,
        collisionCategory: meta.collisionCategory,
        shapeClassification: meta.shapeClassification,
        rawVertexCount: meta.rawVertexCount,
        simplifiedVertexCount: meta.simplifiedVertexCount,
        fillColor: meta.fillColor,
        strokeColor: meta.strokeColor,
        isStatic: meta.body.isStatic,
      }
    }

    if (meta.kind === 'polygon' && meta.localVertices) {
      return {
        id: meta.id,
        label: meta.body.label,
        kind: 'polygon',
        x: meta.body.position.x,
        y: meta.body.position.y,
        angle: meta.body.angle,
        localVertices: meta.localVertices.map((v) => ({ x: v.x, y: v.y })),
        strokeWidth: meta.strokeWidth,
        sourceStrokeId: meta.sourceStrokeId,
        collisionCategory: meta.collisionCategory,
        shapeClassification: meta.shapeClassification,
        rawVertexCount: meta.rawVertexCount,
        simplifiedVertexCount: meta.simplifiedVertexCount,
        fillColor: meta.fillColor,
        strokeColor: meta.strokeColor,
        isStatic: meta.body.isStatic,
      }
    }

    return {
      id: meta.id,
      label: meta.body.label,
      kind: meta.kind,
      x: meta.body.position.x,
      y: meta.body.position.y,
      angle: meta.body.angle,
      radius: meta.radius,
      width: meta.width,
      height: meta.height,
      sourceStrokeId: meta.sourceStrokeId,
      collisionCategory: meta.collisionCategory,
      fillColor: meta.fillColor,
      strokeColor: meta.strokeColor,
      isStatic: meta.body.isStatic,
    }
  }

  const spawnStrokeBody = (
    normalizedStroke: StrokePath,
    options: ClosedShapeBodyOptions = {},
  ): PhysicsBodyRenderSnapshot | null => {
    if (disposed) {
      return null
    }

    const built = createNormalizedStrokePhysicsBody(
      normalizedStroke,
      stageSize,
      options,
    )
    if (!built) {
      return null
    }

    const incomingPartCount =
      built.kind === 'compound' ? built.compound.parts.length : 1
    if (!ensureDynamicCapacity(incomingPartCount)) {
      return null
    }

    const strokeCollisionFilter: Matter.ICollisionFilter = {
      category: PHYSICS_COLLISION_CATEGORY.STROKE,
      mask:
        PHYSICS_COLLISION_CATEGORY.BOUNDARY |
        PHYSICS_COLLISION_CATEGORY.STROKE |
        PHYSICS_COLLISION_CATEGORY.TEST_BALL |
        PHYSICS_COLLISION_CATEGORY.BODY_COLLIDER,
      group: 0,
    }

    if (built.kind === 'polygon') {
      applyCollisionFilter(built.body, strokeCollisionFilter)
      const meta: TrackedBodyMeta = {
        id: built.body.id,
        kind: 'polygon',
        body: built.body,
        localVertices: built.localVertices,
        strokeWidth: built.width,
        sourceStrokeId: built.strokeId,
        collisionCategory: PHYSICS_COLLISION_CATEGORY.STROKE,
        shapeClassification: built.analysis.classification,
        rawVertexCount: built.rawVertexCount,
        simplifiedVertexCount: built.simplifiedVertexCount,
        fillColor: built.color,
        strokeColor: built.color,
      }
      registerBody(meta)
      strokeUndoStack.push(meta.id)
      return toRenderSnapshot(meta)
    }

    const { compound } = built
    applyCollisionFilter(compound.body, strokeCollisionFilter)
    const meta: TrackedBodyMeta = {
      id: compound.body.id,
      kind: 'compound',
      body: compound.body,
      parts: compound.parts,
      sourceStrokeId: compound.strokeId,
      collisionCategory: PHYSICS_COLLISION_CATEGORY.STROKE,
      shapeClassification: built.analysis.classification,
      rawVertexCount: compound.rawVertexCount,
      simplifiedVertexCount: compound.simplifiedVertexCount,
      fillColor: compound.color,
      strokeColor: compound.color,
    }
    registerBody(meta)
    strokeUndoStack.push(meta.id)

    return toRenderSnapshot(meta)
  }

  const stepAtTimestamp = (nowMs: number): boolean => {
    if (disposed) {
      return false
    }

    if (paused) {
      resetTiming()
      return false
    }

    const timing = computeFixedTimestepSteps(
      lastTimestampMs,
      nowMs,
      accumulatorMs,
    )
    lastTimestampMs = timing.nextTimestampMs
    accumulatorMs = timing.nextAccumulatorMs
    lastFrameDeltaMs = timing.frameDeltaMs

    if (timing.wasCapped) {
      cappedFrameCount += 1
    }

    if (timing.stepsToRun === 0) {
      return false
    }

    if (
      staleProxyTimeoutMs > 0 &&
      lastProxySyncMs !== null &&
      nowMs - lastProxySyncMs > staleProxyTimeoutMs
    ) {
      if (headProxyBody || bodySegments.size > 0 || handProxyBody) {
        clearTrackingColliders()
        staleColliderRemovalCount += 1
      } else {
        lastProxySyncMs = null
      }
    }

    for (let i = 0; i < timing.stepsToRun; i += 1) {
      advanceMovingProxiesForSubstep(timing.stepsToRun - i)
      Matter.Engine.update(engine, FIXED_TIMESTEP_MS)
      totalSubsteps += 1
    }

    return true
  }

  const resetTiming = (): void => {
    lastTimestampMs = null
    accumulatorMs = 0
    lastFrameDeltaMs = 0
  }

  const pruneOffstageDynamicBodies = (margin = 200): number => {
    if (disposed) {
      return 0
    }

    let removed = 0
    for (const [id, meta] of trackedBodies.entries()) {
      if (meta.body.isStatic) continue

      const { x, y } = meta.body.position
      if (
        y > stageSize.height + margin ||
        x < -margin ||
        x > stageSize.width + margin
      ) {
        Matter.Composite.remove(engine.world, meta.body)
        trackedBodies.delete(id)
        removed += 1
      }
    }

    return removed
  }

  /**
   * Pops the latest spawned stroke ID (LIFO) and resolves metadata via O(1) Map lookup.
   * Skips stale IDs already evicted/pruned; Matter.Composite.remove remains O(N) in world body count.
   */
  const undoLatestStrokeBody = (): UndoStrokeBodyResult => {
    if (disposed) {
      return {
        undone: false,
        removedBody: null,
        skippedStaleIds: 0,
        remainingUndoCount: 0,
      }
    }

    let skippedStaleIds = 0
    while (strokeUndoStack.length > 0) {
      const candidateBodyId = strokeUndoStack.pop()!
      const meta = trackedBodies.get(candidateBodyId)
      if (
        !meta ||
        meta.collisionCategory !== PHYSICS_COLLISION_CATEGORY.STROKE ||
        !meta.sourceStrokeId
      ) {
        skippedStaleIds += 1
        continue
      }

      const removedBody = toRenderSnapshot(meta)
      Matter.Composite.remove(engine.world, meta.body)
      trackedBodies.delete(candidateBodyId)

      return {
        undone: true,
        removedBody,
        skippedStaleIds,
        remainingUndoCount: strokeUndoStack.length,
      }
    }

    return {
      undone: false,
      removedBody: null,
      skippedStaleIds,
      remainingUndoCount: 0,
    }
  }

  const clearDynamicBodies = (): void => {
    if (disposed) {
      return
    }

    for (const [id, meta] of trackedBodies.entries()) {
      if (meta.body.isStatic) continue
      Matter.Composite.remove(engine.world, meta.body)
      trackedBodies.delete(id)
    }
    strokeUndoStack.length = 0
    resetTiming()
  }

  const setPaused = (nextPaused: boolean): boolean => {
    if (disposed) {
      return false
    }

    paused = Boolean(nextPaused)
    resetTiming()
    return paused
  }

  const resetSimulation = (): { clearedDynamicCount: number } => {
    if (disposed) {
      return { clearedDynamicCount: 0 }
    }

    let clearedDynamicCount = 0
    for (const [id, meta] of trackedBodies.entries()) {
      if (meta.body.isStatic) continue
      Matter.Composite.remove(engine.world, meta.body)
      trackedBodies.delete(id)
      clearedDynamicCount += 1
    }

    strokeUndoStack.length = 0
    queuedHeadTarget = null
    queuedSegmentTargets.clear()
    queuedHandTarget = null
    paused = false
    totalSubsteps = 0
    cappedFrameCount = 0
    evictedBodyCount = 0
    clampedStepCount = 0
    constrainedJumpCount = 0
    resetTiming()

    return { clearedDynamicCount }
  }

  const getRenderBodies = (): PhysicsBodyRenderSnapshot[] => {
    if (disposed) {
      return []
    }

    const snapshots: PhysicsBodyRenderSnapshot[] = []
    for (const meta of trackedBodies.values()) {
      snapshots.push(toRenderSnapshot(meta))
    }
    return snapshots
  }

  const removeHeadProxy = (): void => {
    queuedHeadTarget = null
    if (headProxyBody) {
      Matter.Composite.remove(engine.world, headProxyBody)
      headProxyBody = null
      headProxyRadius = 0
      headProxySource = undefined
    }
  }

  const isValidHeadSpec = (
    spec: HeadColliderInput | null,
  ): spec is HeadColliderInput => {
    return (
      spec !== null &&
      Number.isFinite(spec.x) &&
      Number.isFinite(spec.y) &&
      Number.isFinite(spec.radius) &&
      spec.radius > 0
    )
  }

  const createOrRebuildHeadProxy = (spec: HeadColliderInput): void => {
    if (headProxyBody) {
      Matter.Composite.remove(engine.world, headProxyBody)
    }

    headProxyBody = Matter.Bodies.circle(spec.x, spec.y, spec.radius, {
      isStatic: true,
      restitution: 0.65,
      friction: 0.15,
      label: 'pose-head-proxy',
      collisionFilter: { ...BODY_COLLIDER_COLLISION_FILTER },
    })
    headProxyRadius = spec.radius
    headProxySource = spec.source
    queuedHeadTarget = null
    Matter.Composite.add(engine.world, headProxyBody)
  }

  const syncHeadCollider = (
    spec: HeadColliderInput | null,
  ): HeadColliderSnapshot | null => {
    if (disposed) {
      return null
    }

    queuedHeadTarget = null
    if (!isValidHeadSpec(spec)) {
      removeHeadProxy()
      return null
    }

    const needsRebuild =
      !headProxyBody || Math.abs(spec.radius - headProxyRadius) > 1.5

    if (needsRebuild) {
      createOrRebuildHeadProxy(spec)
    } else if (headProxyBody) {
      Matter.Body.setPosition(headProxyBody, { x: spec.x, y: spec.y })
      zeroBodyMotion(headProxyBody)
      headProxySource = spec.source
    }

    return headProxyBody
      ? {
          x: headProxyBody.position.x,
          y: headProxyBody.position.y,
          radius: headProxyRadius,
          source: headProxySource,
        }
      : null
  }

  const getHeadCollider = (): HeadColliderSnapshot | null => {
    if (disposed || !headProxyBody) {
      return null
    }

    return {
      x: headProxyBody.position.x,
      y: headProxyBody.position.y,
      radius: headProxyRadius,
      source: headProxySource,
    }
  }

  const isValidSegmentSpec = (seg: BodySegmentColliderInput): boolean => {
    return (
      Number.isFinite(seg.x) &&
      Number.isFinite(seg.y) &&
      Number.isFinite(seg.length) &&
      Number.isFinite(seg.thickness) &&
      Number.isFinite(seg.angle) &&
      seg.length > 0 &&
      seg.thickness > 0
    )
  }

  const createOrRebuildSegmentProxy = (seg: BodySegmentColliderInput): void => {
    const existing = bodySegments.get(seg.id)
    if (existing) {
      Matter.Composite.remove(engine.world, existing.body)
    }

    const rectBody = Matter.Bodies.rectangle(
      seg.x,
      seg.y,
      seg.length,
      seg.thickness,
      {
        isStatic: true,
        angle: seg.angle,
        restitution: 0.6,
        friction: 0.15,
        label: `pose-${seg.id}`,
        collisionFilter: { ...BODY_COLLIDER_COLLISION_FILTER },
      },
    )
    Matter.Composite.add(engine.world, rectBody)
    bodySegments.set(seg.id, {
      body: rectBody,
      width: seg.length,
      height: seg.thickness,
    })
    queuedSegmentTargets.delete(seg.id)
  }

  const syncBodySegmentColliders = (
    segments: readonly BodySegmentColliderInput[],
  ): BodySegmentColliderSnapshot[] => {
    if (disposed) {
      return []
    }

    queuedSegmentTargets.clear()
    const activeIds = new Set<BodySegmentId>()

    for (const seg of segments) {
      if (!isValidSegmentSpec(seg)) {
        continue
      }

      activeIds.add(seg.id)
      const existing = bodySegments.get(seg.id)
      const needsRebuild =
        !existing ||
        Math.abs(seg.length - existing.width) > 3 ||
        Math.abs(seg.thickness - existing.height) > 2

      if (needsRebuild) {
        createOrRebuildSegmentProxy(seg)
      } else if (existing) {
        Matter.Body.setPosition(existing.body, { x: seg.x, y: seg.y })
        Matter.Body.setAngle(existing.body, seg.angle)
        zeroBodyMotion(existing.body)
      }
    }

    for (const [id, existing] of bodySegments.entries()) {
      if (!activeIds.has(id)) {
        Matter.Composite.remove(engine.world, existing.body)
        bodySegments.delete(id)
      }
    }

    return getBodySegmentColliders()
  }

  const getBodySegmentColliders = (): BodySegmentColliderSnapshot[] => {
    if (disposed) {
      return []
    }

    const snapshots: BodySegmentColliderSnapshot[] = []
    for (const [id, entry] of bodySegments.entries()) {
      snapshots.push({
        id,
        x: entry.body.position.x,
        y: entry.body.position.y,
        width: entry.width,
        height: entry.height,
        angle: entry.body.angle,
      })
    }
    return snapshots
  }

  const removeHandProxy = (): void => {
    queuedHandTarget = null
    if (handProxyBody) {
      Matter.Composite.remove(engine.world, handProxyBody)
      handProxyBody = null
      handProxyWidth = 0
      handProxyHeight = 0
      handProxyHandedness = undefined
    }
  }

  const isValidHandSpec = (
    spec: HandColliderInput | null,
  ): spec is HandColliderInput => {
    return (
      spec !== null &&
      Number.isFinite(spec.x) &&
      Number.isFinite(spec.y) &&
      Number.isFinite(spec.width) &&
      Number.isFinite(spec.height) &&
      Number.isFinite(spec.angle) &&
      spec.width > 0 &&
      spec.height > 0
    )
  }

  const createOrRebuildHandProxy = (spec: HandColliderInput): void => {
    if (handProxyBody) {
      Matter.Composite.remove(engine.world, handProxyBody)
    }

    handProxyBody = Matter.Bodies.rectangle(
      spec.x,
      spec.y,
      spec.width,
      spec.height,
      {
        isStatic: true,
        angle: spec.angle,
        restitution: 0.65,
        friction: 0.15,
        label: 'hand-palm-proxy',
        collisionFilter: { ...BODY_COLLIDER_COLLISION_FILTER },
      },
    )
    handProxyWidth = spec.width
    handProxyHeight = spec.height
    handProxyHandedness = spec.handedness
    queuedHandTarget = null
    Matter.Composite.add(engine.world, handProxyBody)
  }

  const getHandCollider = (): HandColliderSnapshot | null => {
    if (disposed || !handProxyBody) {
      return null
    }

    return {
      x: handProxyBody.position.x,
      y: handProxyBody.position.y,
      width: handProxyWidth,
      height: handProxyHeight,
      angle: handProxyBody.angle,
      handedness: handProxyHandedness,
    }
  }

  const syncHandCollider = (
    spec: HandColliderInput | null,
  ): HandColliderSnapshot | null => {
    if (disposed) {
      return null
    }

    queuedHandTarget = null
    if (!isValidHandSpec(spec)) {
      removeHandProxy()
      return null
    }

    const needsRebuild =
      !handProxyBody ||
      Math.abs(spec.width - handProxyWidth) > 3 ||
      Math.abs(spec.height - handProxyHeight) > 3

    if (needsRebuild) {
      createOrRebuildHandProxy(spec)
    } else if (handProxyBody) {
      Matter.Body.setPosition(handProxyBody, { x: spec.x, y: spec.y })
      Matter.Body.setAngle(handProxyBody, spec.angle)
      zeroBodyMotion(handProxyBody)
      handProxyHandedness = spec.handedness
    }

    return getHandCollider()
  }

  const clearTrackingColliders = (): void => {
    lastProxySyncMs = null
    if (disposed) {
      return
    }

    removeHeadProxy()
    for (const entry of bodySegments.values()) {
      Matter.Composite.remove(engine.world, entry.body)
    }
    bodySegments.clear()
    queuedSegmentTargets.clear()
    removeHandProxy()
  }

  /**
   * Queues latest body/hand targets while updating existence or major size changes immediately.
   * Position and angle updates on live proxies apply inside stepAtTimestamp once per simulation tick.
   */
  const queueMovingProxyTargets = (
    targets: MovingProxyTargetsInput,
    nowMs?: number,
  ): void => {
    if (disposed) {
      return
    }

    if (nowMs !== undefined && Number.isFinite(nowMs)) {
      lastProxySyncMs = nowMs
    }

    if (!isValidHeadSpec(targets.head)) {
      removeHeadProxy()
    } else if (
      !headProxyBody ||
      Math.abs(targets.head.radius - headProxyRadius) > 1.5
    ) {
      createOrRebuildHeadProxy(targets.head)
    } else {
      headProxySource = targets.head.source
      queuedHeadTarget = targets.head
    }

    const activeSegmentIds = new Set<BodySegmentId>()
    for (const seg of targets.segments) {
      if (!isValidSegmentSpec(seg)) {
        continue
      }

      activeSegmentIds.add(seg.id)
      const existing = bodySegments.get(seg.id)
      const needsRebuild =
        !existing ||
        Math.abs(seg.length - existing.width) > 3 ||
        Math.abs(seg.thickness - existing.height) > 2

      if (needsRebuild) {
        createOrRebuildSegmentProxy(seg)
      } else {
        queuedSegmentTargets.set(seg.id, seg)
      }
    }

    for (const [id, existing] of bodySegments.entries()) {
      if (!activeSegmentIds.has(id)) {
        Matter.Composite.remove(engine.world, existing.body)
        bodySegments.delete(id)
        queuedSegmentTargets.delete(id)
      }
    }

    if (!isValidHandSpec(targets.hand)) {
      removeHandProxy()
    } else if (
      !handProxyBody ||
      Math.abs(targets.hand.width - handProxyWidth) > 3 ||
      Math.abs(targets.hand.height - handProxyHeight) > 3
    ) {
      createOrRebuildHandProxy(targets.hand)
    } else {
      handProxyHandedness = targets.hand.handedness
      queuedHandTarget = targets.hand
    }
  }

  const stepQueuedKinematicProxy = (
    body: Matter.Body,
    targetX: number,
    targetY: number,
    targetAngle: number | null,
    remainingSteps: number,
    onReached: () => void,
  ): void => {
    const outcome = advanceKinematicBodyTowards(
      body,
      targetX,
      targetY,
      targetAngle,
      remainingSteps,
      kinematicLimits,
    )
    if (outcome.wasStepClamped) {
      clampedStepCount += 1
    }
    if (outcome.wasTeleportConstrained) {
      constrainedJumpCount += 1
    }
    if (outcome.reachedTarget) {
      onReached()
    }
  }

  const advanceMovingProxiesForSubstep = (remainingSteps: number): void => {
    if (headProxyBody) {
      if (queuedHeadTarget) {
        stepQueuedKinematicProxy(
          headProxyBody,
          queuedHeadTarget.x,
          queuedHeadTarget.y,
          null,
          remainingSteps,
          () => {
            queuedHeadTarget = null
          },
        )
      } else {
        zeroBodyMotion(headProxyBody)
      }
    } else {
      queuedHeadTarget = null
    }

    for (const [id, entry] of bodySegments.entries()) {
      const queued = queuedSegmentTargets.get(id)
      if (queued) {
        stepQueuedKinematicProxy(
          entry.body,
          queued.x,
          queued.y,
          queued.angle,
          remainingSteps,
          () => {
            queuedSegmentTargets.delete(id)
          },
        )
      } else {
        zeroBodyMotion(entry.body)
      }
    }

    if (handProxyBody) {
      if (queuedHandTarget) {
        stepQueuedKinematicProxy(
          handProxyBody,
          queuedHandTarget.x,
          queuedHandTarget.y,
          queuedHandTarget.angle,
          remainingSteps,
          () => {
            queuedHandTarget = null
          },
        )
      } else {
        zeroBodyMotion(handProxyBody)
      }
    } else {
      queuedHandTarget = null
    }
  }

  const getDiagnostics = (): StagePhysicsDiagnostics => {
    let dynamicBodyCount = 0
    let dynamicPartCount = 0
    let staticBodyCount = 0
    for (const meta of trackedBodies.values()) {
      if (meta.body.isStatic) {
        staticBodyCount += 1
      } else {
        dynamicBodyCount += 1
        dynamicPartCount += countMetaParts(meta)
      }
    }

    return {
      bodyCount: engine.world.bodies.length,
      dynamicBodyCount,
      dynamicPartCount,
      staticBodyCount,
      maxDynamicBodies,
      maxWorldParts,
      evictedBodyCount,
      totalSubsteps,
      cappedFrameCount,
      resizeCount,
      hasHeadCollider: headProxyBody !== null,
      bodySegmentCount: bodySegments.size,
      hasHandCollider: handProxyBody !== null,
      trackingColliderCount:
        (headProxyBody ? 1 : 0) + bodySegments.size + (handProxyBody ? 1 : 0),
      clampedStepCount,
      constrainedJumpCount,
      staleColliderRemovalCount,
      undoStackCount: strokeUndoStack.length,
      isPaused: paused,
      lastFrameDeltaMs,
      stageSize: { ...stageSize },
    }
  }

  /**
   * Resize policy ('rebuild-and-reset'): rebuild static boundaries for the new
   * stage size and reset dynamic bodies/timing cleanly so moving walls never trap objects.
   */
  const rebuildForResize = (nextSize: Size2D): boolean => {
    if (
      disposed ||
      !Number.isFinite(nextSize.width) ||
      !Number.isFinite(nextSize.height) ||
      nextSize.width <= 0 ||
      nextSize.height <= 0
    ) {
      return false
    }

    const normalizedWidth = Math.max(1, Math.round(nextSize.width))
    const normalizedHeight = Math.max(1, Math.round(nextSize.height))
    if (
      normalizedWidth === stageSize.width &&
      normalizedHeight === stageSize.height
    ) {
      return false
    }

    trackedBodies.clear()
    strokeUndoStack.length = 0
    headProxyBody = null
    headProxyRadius = 0
    headProxySource = undefined
    bodySegments.clear()
    handProxyBody = null
    handProxyWidth = 0
    handProxyHeight = 0
    handProxyHandedness = undefined
    queuedHeadTarget = null
    queuedSegmentTargets.clear()
    queuedHandTarget = null
    lastProxySyncMs = null
    Matter.Composite.clear(engine.world, false)
    Matter.Engine.clear(engine)

    stageSize = { width: normalizedWidth, height: normalizedHeight }
    engine = createConfiguredEngine()
    addStageBoundaries(stageSize)
    resetTiming()
    totalSubsteps = 0
    cappedFrameCount = 0
    evictedBodyCount = 0
    clampedStepCount = 0
    constrainedJumpCount = 0
    staleColliderRemovalCount = 0
    paused = false
    resizeCount += 1

    return true
  }

  const dispose = (): void => {
    if (disposed) {
      return
    }

    trackedBodies.clear()
    strokeUndoStack.length = 0
    headProxyBody = null
    headProxyRadius = 0
    headProxySource = undefined
    bodySegments.clear()
    handProxyBody = null
    handProxyWidth = 0
    handProxyHeight = 0
    handProxyHandedness = undefined
    queuedHeadTarget = null
    queuedSegmentTargets.clear()
    queuedHandTarget = null
    lastProxySyncMs = null
    Matter.Composite.clear(engine.world, false)
    Matter.Engine.clear(engine)
    paused = false
    disposed = true
  }

  const getTrackedStrokeIds = (): string[] => {
    const ids: string[] = []
    for (const meta of trackedBodies.values()) {
      if (meta.sourceStrokeId) {
        ids.push(meta.sourceStrokeId)
      }
    }
    return ids
  }

  return {
    spawnBall,
    spawnStrokeBody,
    undoLatestStrokeBody,
    syncHeadCollider,
    getHeadCollider,
    syncBodySegmentColliders,
    getBodySegmentColliders,
    syncHandCollider,
    getHandCollider,
    queueMovingProxyTargets,
    clearTrackingColliders,
    stepAtTimestamp,
    setPaused,
    isPaused: () => paused,
    resetSimulation,
    resetTiming,
    rebuildForResize,
    pruneOffstageDynamicBodies,
    clearDynamicBodies,
    getRenderBodies,
    getTrackedStrokeIds,
    getDiagnostics,
    dispose,
    isDisposed: () => disposed,
  }
}

export function renderPhysicsBodies(
  ctx: CanvasRenderingContext2D,
  bodies: readonly PhysicsBodyRenderSnapshot[],
): void {
  for (const body of bodies) {
    if (body.kind === 'compound' && body.parts) {
      ctx.fillStyle = body.fillColor
      for (const part of body.parts) {
        ctx.save()
        ctx.translate(part.x, part.y)
        ctx.rotate(part.angle)

        if (part.kind === 'circle' && part.radius !== undefined) {
          ctx.beginPath()
          ctx.arc(0, 0, part.radius, 0, Math.PI * 2)
          ctx.fill()
        } else if (
          part.kind === 'rectangle' &&
          part.width !== undefined &&
          part.height !== undefined
        ) {
          ctx.fillRect(-part.width / 2, -part.height / 2, part.width, part.height)
        }

        ctx.restore()
      }
      continue
    }

    ctx.save()
    ctx.translate(body.x, body.y)
    ctx.rotate(body.angle)

    if (body.kind === 'circle' && body.radius !== undefined) {
      ctx.beginPath()
      ctx.arc(0, 0, body.radius, 0, Math.PI * 2)
      ctx.fillStyle = body.fillColor
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = body.strokeColor
      ctx.stroke()

      if (!body.isStatic) {
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(body.radius * 0.8, 0)
        ctx.strokeStyle = body.strokeColor
        ctx.lineWidth = 2
        ctx.stroke()
      }
    } else if (
      body.kind === 'polygon' &&
      body.localVertices &&
      body.localVertices.length >= 3
    ) {
      ctx.beginPath()
      ctx.moveTo(body.localVertices[0].x, body.localVertices[0].y)
      for (let i = 1; i < body.localVertices.length; i += 1) {
        ctx.lineTo(body.localVertices[i].x, body.localVertices[i].y)
      }
      ctx.closePath()

      ctx.save()
      ctx.globalAlpha = 0.32
      ctx.fillStyle = body.fillColor
      ctx.fill()
      ctx.restore()

      // Clip thick border inside polygon vertices so outer edge aligns 1:1 with Matter collider.
      ctx.save()
      ctx.clip()
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.lineWidth = (body.strokeWidth ?? 4) * 2
      ctx.strokeStyle = body.strokeColor
      ctx.stroke()
      ctx.restore()
    } else if (
      body.kind === 'rectangle' &&
      body.width !== undefined &&
      body.height !== undefined
    ) {
      ctx.fillStyle = body.fillColor
      ctx.fillRect(-body.width / 2, -body.height / 2, body.width, body.height)
      ctx.lineWidth = 1.5
      ctx.strokeStyle = body.strokeColor
      ctx.strokeRect(-body.width / 2, -body.height / 2, body.width, body.height)
    }

    ctx.restore()
  }
}
