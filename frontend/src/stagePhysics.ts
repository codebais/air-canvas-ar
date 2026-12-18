import Matter from 'matter-js'
import { getContainedVideoRect, type Point2D, type Size2D } from './videoGeometry'

export const FIXED_TIMESTEP_MS = 1000 / 60
export const MAX_FRAME_DELTA_MS = 50
export const MAX_SUBSTEPS_PER_FRAME = 4
export const DEFAULT_STAGE_GRAVITY_Y = 1
export const DEFAULT_STAGE_BALL_RADIUS = 20

export interface FixedTimestepStepResult {
  frameDeltaMs: number
  stepsToRun: number
  nextAccumulatorMs: number
  nextTimestampMs: number
  wasCapped: boolean
}

export interface PhysicsBodyRenderSnapshot {
  id: number
  label: string
  kind: 'circle' | 'rectangle'
  x: number
  y: number
  angle: number
  radius?: number
  width?: number
  height?: number
  fillColor: string
  strokeColor: string
  isStatic: boolean
}

export interface StagePhysicsDiagnostics {
  bodyCount: number
  dynamicBodyCount: number
  totalSubsteps: number
  cappedFrameCount: number
  lastFrameDeltaMs: number
  stageSize: Size2D
}

export interface SpawnBallOptions {
  position?: Point2D
  radius?: number
  restitution?: number
  friction?: number
  fillColor?: string
}

interface TrackedBodyMeta {
  id: number
  kind: 'circle' | 'rectangle'
  body: Matter.Body
  radius?: number
  width?: number
  height?: number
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

export function createStagePhysicsWorld(initialStageSize: Size2D) {
  const stageSize: Size2D = {
    width: Math.max(1, initialStageSize.width),
    height: Math.max(1, initialStageSize.height),
  }

  const engine = Matter.Engine.create({
    gravity: { x: 0, y: DEFAULT_STAGE_GRAVITY_Y },
  })

  const trackedBodies = new Map<number, TrackedBodyMeta>()
  let lastTimestampMs: number | null = null
  let accumulatorMs = 0
  let totalSubsteps = 0
  let cappedFrameCount = 0
  let lastFrameDeltaMs = 0
  let disposed = false

  const registerBody = (meta: TrackedBodyMeta): void => {
    trackedBodies.set(meta.id, meta)
    Matter.Composite.add(engine.world, meta.body)
  }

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

    const fillColor = options.fillColor ?? '#f97316'
    const body = Matter.Bodies.circle(pos.x, pos.y, radius, {
      restitution: options.restitution ?? 0.72,
      friction: options.friction ?? 0.1,
      frictionAir: 0.004,
      label: 'stage-ball',
    })

    const meta: TrackedBodyMeta = {
      id: body.id,
      kind: 'circle',
      body,
      radius,
      fillColor,
      strokeColor: '#ffffff',
    }
    registerBody(meta)

    return {
      id: body.id,
      label: body.label,
      kind: 'circle',
      x: body.position.x,
      y: body.position.y,
      angle: body.angle,
      radius,
      fillColor,
      strokeColor: meta.strokeColor,
      isStatic: body.isStatic,
    }
  }

  const stepAtTimestamp = (nowMs: number): boolean => {
    if (disposed) {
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

    for (let i = 0; i < timing.stepsToRun; i += 1) {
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

  const clearDynamicBodies = (): void => {
    if (disposed) {
      return
    }

    for (const [id, meta] of trackedBodies.entries()) {
      if (meta.body.isStatic) continue
      Matter.Composite.remove(engine.world, meta.body)
      trackedBodies.delete(id)
    }
    resetTiming()
  }

  const getRenderBodies = (): PhysicsBodyRenderSnapshot[] => {
    if (disposed) {
      return []
    }

    const snapshots: PhysicsBodyRenderSnapshot[] = []
    for (const meta of trackedBodies.values()) {
      snapshots.push({
        id: meta.id,
        label: meta.body.label,
        kind: meta.kind,
        x: meta.body.position.x,
        y: meta.body.position.y,
        angle: meta.body.angle,
        radius: meta.radius,
        width: meta.width,
        height: meta.height,
        fillColor: meta.fillColor,
        strokeColor: meta.strokeColor,
        isStatic: meta.body.isStatic,
      })
    }
    return snapshots
  }

  const getDiagnostics = (): StagePhysicsDiagnostics => {
    let dynamicBodyCount = 0
    for (const meta of trackedBodies.values()) {
      if (!meta.body.isStatic) {
        dynamicBodyCount += 1
      }
    }

    return {
      bodyCount: engine.world.bodies.length,
      dynamicBodyCount,
      totalSubsteps,
      cappedFrameCount,
      lastFrameDeltaMs,
      stageSize: { ...stageSize },
    }
  }

  const dispose = (): void => {
    if (disposed) {
      return
    }

    trackedBodies.clear()
    Matter.Composite.clear(engine.world, false)
    Matter.Engine.clear(engine)
    disposed = true
  }

  return {
    spawnBall,
    stepAtTimestamp,
    resetTiming,
    pruneOffstageDynamicBodies,
    clearDynamicBodies,
    getRenderBodies,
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
