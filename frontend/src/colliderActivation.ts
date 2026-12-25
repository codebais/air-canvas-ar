import {
  computeUpperBodySegmentsFromPose,
  type BodySegmentColliderSpec,
  type BodySegmentId,
} from './bodySegmentColliders'
import { computeHandColliderFromHand, type HandColliderSpec } from './handCollider'
import type { TrackedHand } from './handLandmarks'
import { computeHeadColliderFromPose, type HeadColliderSpec } from './headCollider'
import type { PoseBodyLandmarks } from './poseLandmarks'
import type { Size2D } from './videoGeometry'

export const HAND_ACTIVATE_CONFIDENCE = 0.55
export const HAND_HOLD_CONFIDENCE = 0.38
export const DEFAULT_COLLIDER_GRACE_MS = 120
export const DEFAULT_PROXY_SMOOTHING_ALPHA = 0.65
export const DEFAULT_PROXY_DEADBAND_PX = 1.0
export const DEFAULT_PROXY_DEADBAND_RAD = 0.012

export interface ColliderActivationOptions {
  handActivateConfidence?: number
  handHoldConfidence?: number
  graceMs?: number
  smoothingAlpha?: number
  deadbandPx?: number
  deadbandRad?: number
}

export interface ColliderActivationInput {
  pose: PoseBodyLandmarks | null | undefined
  hand: TrackedHand | null | undefined
  videoDimensions: Size2D | null
  stageSize: Size2D
  nowMs: number
}

export interface ColliderActivationOutput {
  head: HeadColliderSpec | null
  segments: BodySegmentColliderSpec[]
  hand: HandColliderSpec | null
  inGrace: {
    head: boolean
    hand: boolean
    segments: BodySegmentId[]
  }
}

function wrapAngleDelta(delta: number): number {
  let wrapped = (delta + Math.PI) % (Math.PI * 2)
  if (wrapped < 0) {
    wrapped += Math.PI * 2
  }
  return wrapped - Math.PI
}

function blendNumber(prev: number, next: number, alpha: number): number {
  return prev + (next - prev) * alpha
}

interface HeadSlotState {
  spec: HeadColliderSpec
  lastValidMs: number
}

interface SegmentSlotState {
  spec: BodySegmentColliderSpec
  lastValidMs: number
}

interface HandSlotState {
  spec: HandColliderSpec
  lastValidMs: number
}

/**
 * Stabilizes body/hand collider activation with confidence hysteresis,
 * EMA jitter smoothing, small deadband suppression, and brief dropout grace.
 */
export function createColliderActivationController(
  options: ColliderActivationOptions = {},
) {
  const handActivateConfidence =
    options.handActivateConfidence ?? HAND_ACTIVATE_CONFIDENCE
  const handHoldConfidence = options.handHoldConfidence ?? HAND_HOLD_CONFIDENCE
  const graceMs = Math.max(0, options.graceMs ?? DEFAULT_COLLIDER_GRACE_MS)
  const smoothingAlpha = Math.min(
    1,
    Math.max(0.05, options.smoothingAlpha ?? DEFAULT_PROXY_SMOOTHING_ALPHA),
  )
  const deadbandPx = Math.max(0, options.deadbandPx ?? DEFAULT_PROXY_DEADBAND_PX)
  const deadbandRad = Math.max(
    0,
    options.deadbandRad ?? DEFAULT_PROXY_DEADBAND_RAD,
  )

  let headState: HeadSlotState | null = null
  const segmentStates = new Map<BodySegmentId, SegmentSlotState>()
  let handState: HandSlotState | null = null

  const reset = (): void => {
    headState = null
    segmentStates.clear()
    handState = null
  }

  const stepHead = (
    rawHead: HeadColliderSpec | null,
    nowMs: number,
  ): { spec: HeadColliderSpec | null; inGrace: boolean } => {
    if (rawHead) {
      if (!headState) {
        headState = { spec: rawHead, lastValidMs: nowMs }
        return { spec: rawHead, inGrace: false }
      }

      const prev = headState.spec
      const dx = Math.abs(rawHead.x - prev.x)
      const dy = Math.abs(rawHead.y - prev.y)
      const dr = Math.abs(rawHead.radius - prev.radius)
      const nextSpec: HeadColliderSpec =
        Math.hypot(dx, dy) < deadbandPx && dr < deadbandPx
          ? { ...prev, source: rawHead.source }
          : {
              x: blendNumber(prev.x, rawHead.x, smoothingAlpha),
              y: blendNumber(prev.y, rawHead.y, smoothingAlpha),
              radius: blendNumber(prev.radius, rawHead.radius, smoothingAlpha),
              source: rawHead.source,
            }

      headState = { spec: nextSpec, lastValidMs: nowMs }
      return { spec: nextSpec, inGrace: false }
    }

    if (headState && nowMs - headState.lastValidMs <= graceMs) {
      return { spec: headState.spec, inGrace: true }
    }

    headState = null
    return { spec: null, inGrace: false }
  }

  const stepSegments = (
    rawSegments: readonly BodySegmentColliderSpec[],
    nowMs: number,
  ): { specs: BodySegmentColliderSpec[]; inGraceIds: BodySegmentId[] } => {
    const incomingById = new Map<BodySegmentId, BodySegmentColliderSpec>()
    for (const seg of rawSegments) {
      incomingById.set(seg.id, seg)
    }

    const activeSpecs: BodySegmentColliderSpec[] = []
    const inGraceIds: BodySegmentId[] = []

    for (const [id, raw] of incomingById.entries()) {
      const existing = segmentStates.get(id)
      if (!existing) {
        segmentStates.set(id, { spec: raw, lastValidMs: nowMs })
        activeSpecs.push(raw)
        continue
      }

      const prev = existing.spec
      const moveDist = Math.hypot(raw.x - prev.x, raw.y - prev.y)
      const angleDiff = wrapAngleDelta(raw.angle - prev.angle)
      const lenDiff = Math.abs(raw.length - prev.length)
      const thickDiff = Math.abs(raw.thickness - prev.thickness)

      const nextSpec: BodySegmentColliderSpec =
        moveDist < deadbandPx &&
        Math.abs(angleDiff) < deadbandRad &&
        lenDiff < deadbandPx &&
        thickDiff < deadbandPx
          ? { ...prev, start: raw.start, end: raw.end }
          : {
              id,
              x: blendNumber(prev.x, raw.x, smoothingAlpha),
              y: blendNumber(prev.y, raw.y, smoothingAlpha),
              length: blendNumber(prev.length, raw.length, smoothingAlpha),
              thickness: blendNumber(prev.thickness, raw.thickness, smoothingAlpha),
              angle: prev.angle + angleDiff * smoothingAlpha,
              start: raw.start,
              end: raw.end,
            }

      segmentStates.set(id, { spec: nextSpec, lastValidMs: nowMs })
      activeSpecs.push(nextSpec)
    }

    for (const [id, existing] of segmentStates.entries()) {
      if (incomingById.has(id)) {
        continue
      }

      if (nowMs - existing.lastValidMs <= graceMs) {
        activeSpecs.push(existing.spec)
        inGraceIds.push(id)
      } else {
        segmentStates.delete(id)
      }
    }

    return { specs: activeSpecs, inGraceIds }
  }

  const stepHand = (
    rawHand: HandColliderSpec | null,
    nowMs: number,
  ): { spec: HandColliderSpec | null; inGrace: boolean } => {
    if (rawHand) {
      if (!handState) {
        handState = { spec: rawHand, lastValidMs: nowMs }
        return { spec: rawHand, inGrace: false }
      }

      const prev = handState.spec
      const moveDist = Math.hypot(rawHand.x - prev.x, rawHand.y - prev.y)
      const angleDiff = wrapAngleDelta(rawHand.angle - prev.angle)
      const widthDiff = Math.abs(rawHand.width - prev.width)
      const heightDiff = Math.abs(rawHand.height - prev.height)

      const nextSpec: HandColliderSpec =
        moveDist < deadbandPx &&
        Math.abs(angleDiff) < deadbandRad &&
        widthDiff < deadbandPx &&
        heightDiff < deadbandPx
          ? { ...prev, handedness: rawHand.handedness }
          : {
              x: blendNumber(prev.x, rawHand.x, smoothingAlpha),
              y: blendNumber(prev.y, rawHand.y, smoothingAlpha),
              width: blendNumber(prev.width, rawHand.width, smoothingAlpha),
              height: blendNumber(prev.height, rawHand.height, smoothingAlpha),
              angle: prev.angle + angleDiff * smoothingAlpha,
              handedness: rawHand.handedness,
            }

      handState = { spec: nextSpec, lastValidMs: nowMs }
      return { spec: nextSpec, inGrace: false }
    }

    if (handState && nowMs - handState.lastValidMs <= graceMs) {
      return { spec: handState.spec, inGrace: true }
    }

    handState = null
    return { spec: null, inGrace: false }
  }

  const step = ({
    pose,
    hand,
    videoDimensions,
    stageSize,
    nowMs,
  }: ColliderActivationInput): ColliderActivationOutput => {
    const safeNowMs = Number.isFinite(nowMs) ? nowMs : 0

    const rawHead = computeHeadColliderFromPose(pose, videoDimensions, stageSize)
    const rawSegments = computeUpperBodySegmentsFromPose(
      pose,
      videoDimensions,
      stageSize,
    )

    // Confidence hysteresis: require higher score to start, lower threshold to hold.
    const handMinConfidence = handState ? handHoldConfidence : handActivateConfidence
    const rawHand = computeHandColliderFromHand(
      hand,
      videoDimensions,
      stageSize,
      handMinConfidence,
    )

    const resolvedHead = stepHead(rawHead, safeNowMs)
    const resolvedSegments = stepSegments(rawSegments, safeNowMs)
    const resolvedHand = stepHand(rawHand, safeNowMs)

    return {
      head: resolvedHead.spec,
      segments: resolvedSegments.specs,
      hand: resolvedHand.spec,
      inGrace: {
        head: resolvedHead.inGrace,
        hand: resolvedHand.inGrace,
        segments: resolvedSegments.inGraceIds,
      },
    }
  }

  return {
    step,
    reset,
  }
}
