import type { PoseBodyLandmarks } from './poseLandmarks'
import { mapNormalizedPointToStage, type Size2D } from './videoGeometry'

export const MIN_HEAD_RADIUS_PX = 22
export const MAX_HEAD_RADIUS_PX = 95
export const MAX_HEAD_STAGE_RATIO = 0.22
export const EAR_RADIUS_MULTIPLIER = 0.62
export const NOSE_TO_EAR_RADIUS_MULTIPLIER = 0.85
export const SHOULDER_RADIUS_MULTIPLIER = 0.24
export const FALLBACK_HEAD_RADIUS_RATIO = 0.08

export type HeadRadiusSource =
  | 'ears'
  | 'single-ear'
  | 'shoulders'
  | 'nose-fallback'

export interface HeadColliderSpec {
  x: number
  y: number
  radius: number
  source: HeadRadiusSource
}

export function clampHeadRadius(rawRadius: number, stageSize: Size2D): number {
  const minStageDim = Math.min(stageSize.width, stageSize.height)
  const stageMax =
    Number.isFinite(minStageDim) && minStageDim > 0
      ? Math.max(MIN_HEAD_RADIUS_PX, minStageDim * MAX_HEAD_STAGE_RATIO)
      : MAX_HEAD_RADIUS_PX

  const upperBound = Math.min(MAX_HEAD_RADIUS_PX, stageMax)
  if (!Number.isFinite(rawRadius) || rawRadius <= 0) {
    return MIN_HEAD_RADIUS_PX
  }

  return Math.min(upperBound, Math.max(MIN_HEAD_RADIUS_PX, rawRadius))
}

/**
 * Builds an approximate circular head collider from confident pose landmarks.
 * Returns null whenever reliable head tracking is unavailable.
 */
export function computeHeadColliderFromPose(
  pose: PoseBodyLandmarks | null | undefined,
  videoDimensions: Size2D | null,
  stageSize: Size2D,
): HeadColliderSpec | null {
  if (!pose || !pose.head || !videoDimensions) {
    return null
  }

  if (
    !Number.isFinite(stageSize.width) ||
    !Number.isFinite(stageSize.height) ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return null
  }

  const head = mapNormalizedPointToStage(pose.head, videoDimensions, stageSize)
  if (!head) {
    return null
  }

  const leftEar = pose.leftEar
    ? mapNormalizedPointToStage(pose.leftEar, videoDimensions, stageSize)
    : null
  const rightEar = pose.rightEar
    ? mapNormalizedPointToStage(pose.rightEar, videoDimensions, stageSize)
    : null

  if (leftEar && rightEar) {
    const earDistance = Math.hypot(leftEar.x - rightEar.x, leftEar.y - rightEar.y)
    const radius = clampHeadRadius(earDistance * EAR_RADIUS_MULTIPLIER, stageSize)
    const midEarX = (leftEar.x + rightEar.x) / 2
    const midEarY = (leftEar.y + rightEar.y) / 2

    return {
      x: (head.x + midEarX) / 2,
      y: (head.y + midEarY) / 2 - radius * 0.08,
      radius,
      source: 'ears',
    }
  }

  const singleEar = leftEar ?? rightEar
  if (singleEar) {
    const noseToEar = Math.hypot(head.x - singleEar.x, head.y - singleEar.y)
    const radius = clampHeadRadius(
      noseToEar * NOSE_TO_EAR_RADIUS_MULTIPLIER,
      stageSize,
    )
    return {
      x: (head.x + singleEar.x) / 2,
      y: head.y - radius * 0.1,
      radius,
      source: 'single-ear',
    }
  }

  const leftShoulder = pose.leftShoulder
    ? mapNormalizedPointToStage(pose.leftShoulder, videoDimensions, stageSize)
    : null
  const rightShoulder = pose.rightShoulder
    ? mapNormalizedPointToStage(pose.rightShoulder, videoDimensions, stageSize)
    : null

  if (leftShoulder && rightShoulder) {
    const shoulderSpan = Math.hypot(
      leftShoulder.x - rightShoulder.x,
      leftShoulder.y - rightShoulder.y,
    )
    const radius = clampHeadRadius(
      shoulderSpan * SHOULDER_RADIUS_MULTIPLIER,
      stageSize,
    )
    return {
      x: head.x,
      y: head.y - radius * 0.15,
      radius,
      source: 'shoulders',
    }
  }

  const fallbackRadius = clampHeadRadius(
    Math.min(stageSize.width, stageSize.height) * FALLBACK_HEAD_RADIUS_RATIO,
    stageSize,
  )
  return {
    x: head.x,
    y: head.y - fallbackRadius * 0.15,
    radius: fallbackRadius,
    source: 'nose-fallback',
  }
}
