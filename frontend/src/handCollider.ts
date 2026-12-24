import type { TrackedHand } from './handLandmarks'
import { mapNormalizedPointToStage, type Size2D } from './videoGeometry'

export const HAND_WRIST_INDEX = 0
export const HAND_INDEX_MCP_INDEX = 5
export const HAND_MIDDLE_MCP_INDEX = 9
export const HAND_PINKY_MCP_INDEX = 17

export const MIN_HAND_COLLIDER_CONFIDENCE = 0.5
export const MIN_HAND_PALM_LENGTH_PX = 8
export const MIN_HAND_WIDTH_PX = 24
export const MAX_HAND_WIDTH_PX = 88
export const MIN_HAND_HEIGHT_PX = 18
export const MAX_HAND_HEIGHT_PX = 64

export interface HandColliderSpec {
  x: number
  y: number
  width: number
  height: number
  angle: number
  handedness: string
}

function clampHandDimension(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return min
  }

  return Math.min(max, Math.max(min, value))
}

/**
 * Computes a rotated rectangular palm collider from reliable tracked hand landmarks.
 * Uses wrist (0) -> middle MCP (9) for stable palm orientation even when turning edge-on.
 */
export function computeHandColliderFromHand(
  hand: TrackedHand | null | undefined,
  videoDimensions: Size2D | null,
  stageSize: Size2D,
  minConfidence = MIN_HAND_COLLIDER_CONFIDENCE,
): HandColliderSpec | null {
  if (
    !hand ||
    !videoDimensions ||
    !Number.isFinite(stageSize.width) ||
    !Number.isFinite(stageSize.height) ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return null
  }

  if (
    !Array.isArray(hand.landmarks) ||
    hand.landmarks.length <= HAND_PINKY_MCP_INDEX
  ) {
    return null
  }

  if (
    hand.confidence !== null &&
    (!Number.isFinite(hand.confidence) || hand.confidence < minConfidence)
  ) {
    return null
  }

  const wristRaw = hand.landmarks[HAND_WRIST_INDEX]
  const middleMcpRaw = hand.landmarks[HAND_MIDDLE_MCP_INDEX]
  if (!wristRaw || !middleMcpRaw) {
    return null
  }

  const wrist = mapNormalizedPointToStage(wristRaw, videoDimensions, stageSize)
  const middleMcp = mapNormalizedPointToStage(
    middleMcpRaw,
    videoDimensions,
    stageSize,
  )
  if (!wrist || !middleMcp) {
    return null
  }

  const dx = middleMcp.x - wrist.x
  const dy = middleMcp.y - wrist.y
  const palmLength = Math.hypot(dx, dy)
  if (!Number.isFinite(palmLength) || palmLength < MIN_HAND_PALM_LENGTH_PX) {
    return null
  }

  const indexMcpRaw = hand.landmarks[HAND_INDEX_MCP_INDEX]
  const pinkyMcpRaw = hand.landmarks[HAND_PINKY_MCP_INDEX]
  const indexMcp = indexMcpRaw
    ? mapNormalizedPointToStage(indexMcpRaw, videoDimensions, stageSize)
    : null
  const pinkyMcp = pinkyMcpRaw
    ? mapNormalizedPointToStage(pinkyMcpRaw, videoDimensions, stageSize)
    : null

  const knuckleSpan =
    indexMcp && pinkyMcp
      ? Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y)
      : palmLength * 0.85

  return {
    x: (wrist.x + middleMcp.x) / 2,
    y: (wrist.y + middleMcp.y) / 2,
    width: clampHandDimension(
      palmLength * 1.15,
      MIN_HAND_WIDTH_PX,
      MAX_HAND_WIDTH_PX,
    ),
    height: clampHandDimension(
      Math.max(knuckleSpan * 1.3, palmLength * 0.72),
      MIN_HAND_HEIGHT_PX,
      MAX_HAND_HEIGHT_PX,
    ),
    angle: Math.atan2(dy, dx),
    handedness: hand.handedness.trim() || 'Unknown',
  }
}
