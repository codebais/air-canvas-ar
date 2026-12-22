import type { PoseLandmarkerResult } from './poseTracker'
import type { Point2D } from './videoGeometry'

export const POSE_LANDMARK_COUNT = 33
export const DEFAULT_POSE_INDEX = 0
export const DEFAULT_MIN_POSE_CONFIDENCE = 0.5

// MediaPipe Pose landmark indices for upper-body tracking (torso/hips excluded).
export const POSE_INDICES = {
  head: 0, // Nose as head reference point
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
} as const

export interface PoseBodyLandmarks {
  head: Point2D | null
  leftEar: Point2D | null
  rightEar: Point2D | null
  leftShoulder: Point2D | null
  rightShoulder: Point2D | null
  leftElbow: Point2D | null
  rightElbow: Point2D | null
  leftWrist: Point2D | null
  rightWrist: Point2D | null
}

export interface PoseTrackingFrame {
  pose: PoseBodyLandmarks | null
  hasPose: boolean
}

export const EMPTY_POSE_TRACKING_FRAME: PoseTrackingFrame = {
  pose: null,
  hasPose: false,
}

export interface ExtractPoseOptions {
  poseIndex?: number
  minConfidence?: number
}

interface RawPoseLandmark {
  x: number
  y: number
  visibility: number
  presence?: number
}

function extractConfidentPoint(
  landmark: RawPoseLandmark | undefined,
  minConfidence: number,
): Point2D | null {
  if (!landmark) {
    return null
  }

  if (!Number.isFinite(landmark.x) || !Number.isFinite(landmark.y)) {
    return null
  }

  if (!Number.isFinite(landmark.visibility) || landmark.visibility < minConfidence) {
    return null
  }

  if (
    landmark.presence !== undefined &&
    (!Number.isFinite(landmark.presence) || landmark.presence < minConfidence)
  ) {
    return null
  }

  return { x: landmark.x, y: landmark.y }
}

export function extractPoseTrackingFrame(
  result: PoseLandmarkerResult | null | undefined,
  options: ExtractPoseOptions = {},
): PoseTrackingFrame {
  const poseIndex = options.poseIndex ?? DEFAULT_POSE_INDEX
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_POSE_CONFIDENCE

  if (!result || !Number.isInteger(poseIndex) || poseIndex < 0) {
    return EMPTY_POSE_TRACKING_FRAME
  }

  const rawLandmarks = result.landmarks?.[poseIndex]
  if (!rawLandmarks || rawLandmarks.length < POSE_LANDMARK_COUNT) {
    return EMPTY_POSE_TRACKING_FRAME
  }

  const pose: PoseBodyLandmarks = {
    head: extractConfidentPoint(rawLandmarks[POSE_INDICES.head], minConfidence),
    leftEar: extractConfidentPoint(rawLandmarks[POSE_INDICES.leftEar], minConfidence),
    rightEar: extractConfidentPoint(rawLandmarks[POSE_INDICES.rightEar], minConfidence),
    leftShoulder: extractConfidentPoint(rawLandmarks[POSE_INDICES.leftShoulder], minConfidence),
    rightShoulder: extractConfidentPoint(rawLandmarks[POSE_INDICES.rightShoulder], minConfidence),
    leftElbow: extractConfidentPoint(rawLandmarks[POSE_INDICES.leftElbow], minConfidence),
    rightElbow: extractConfidentPoint(rawLandmarks[POSE_INDICES.rightElbow], minConfidence),
    leftWrist: extractConfidentPoint(rawLandmarks[POSE_INDICES.leftWrist], minConfidence),
    rightWrist: extractConfidentPoint(rawLandmarks[POSE_INDICES.rightWrist], minConfidence),
  }

  const hasAnyPoint = Object.values(pose).some((point) => point !== null)
  if (!hasAnyPoint) {
    return EMPTY_POSE_TRACKING_FRAME
  }

  return {
    pose,
    hasPose: true,
  }
}
