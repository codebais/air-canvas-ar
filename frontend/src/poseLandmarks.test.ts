import { describe, expect, it } from 'vitest'
import {
  EMPTY_POSE_TRACKING_FRAME,
  extractPoseTrackingFrame,
  POSE_INDICES,
  POSE_LANDMARK_COUNT,
} from './poseLandmarks'
import type { PoseLandmarkerResult } from './poseTracker'

function makeFakePoseLandmarks(visibility = 0.9) {
  return Array.from({ length: POSE_LANDMARK_COUNT }, (_, index) => ({
    x: index * 0.02,
    y: index * 0.02,
    z: 0,
    visibility,
    presence: 0.95,
  }))
}

function makePoseResult(
  landmarks: ReturnType<typeof makeFakePoseLandmarks>[],
): PoseLandmarkerResult {
  return {
    landmarks,
    worldLandmarks: [],
    close: () => {},
  }
}

describe('extractPoseTrackingFrame', () => {
  it('returns an empty frame when result is missing, empty, or incomplete', () => {
    expect(extractPoseTrackingFrame(null)).toEqual(EMPTY_POSE_TRACKING_FRAME)
    expect(extractPoseTrackingFrame(undefined)).toEqual(EMPTY_POSE_TRACKING_FRAME)
    expect(extractPoseTrackingFrame(makePoseResult([]))).toEqual(EMPTY_POSE_TRACKING_FRAME)

    const tooFew = makeFakePoseLandmarks().slice(0, 17)
    expect(extractPoseTrackingFrame(makePoseResult([tooFew]))).toEqual(
      EMPTY_POSE_TRACKING_FRAME,
    )
  })

  it('extracts head reference, shoulders, elbows, and wrists for one selected person', () => {
    const person = makeFakePoseLandmarks()
    person[POSE_INDICES.head].x = 0.5
    person[POSE_INDICES.head].y = 0.2
    person[POSE_INDICES.leftShoulder].x = 0.6
    person[POSE_INDICES.leftShoulder].y = 0.35
    person[POSE_INDICES.rightWrist].x = 0.25
    person[POSE_INDICES.rightWrist].y = 0.55

    const secondPerson = makeFakePoseLandmarks()
    secondPerson[POSE_INDICES.head].x = 0.9

    const frame = extractPoseTrackingFrame(makePoseResult([person, secondPerson]))

    expect(frame.hasPose).toBe(true)
    expect(frame.pose?.head).toEqual({ x: 0.5, y: 0.2 })
    expect(frame.pose?.leftEar).toEqual({ x: 0.14, y: 0.14 })
    expect(frame.pose?.rightEar).toEqual({ x: 0.16, y: 0.16 })
    expect(frame.pose?.leftShoulder).toEqual({ x: 0.6, y: 0.35 })
    expect(frame.pose?.rightWrist).toEqual({ x: 0.25, y: 0.55 })
    expect(frame.pose?.leftElbow).toEqual({ x: 0.26, y: 0.26 })
    expect(frame.pose?.rightElbow).toEqual({ x: 0.28, y: 0.28 })
    expect(frame.pose?.leftWrist).toEqual({ x: 0.3, y: 0.3 })
    expect(frame.pose?.rightShoulder).toEqual({ x: 0.24, y: 0.24 })
  })

  it('drops low-confidence points and returns empty when all upper-body points fail', () => {
    const lowConfidenceAll = makeFakePoseLandmarks(0.2)
    expect(extractPoseTrackingFrame(makePoseResult([lowConfidenceAll]))).toEqual(
      EMPTY_POSE_TRACKING_FRAME,
    )

    const partial = makeFakePoseLandmarks(0.9)
    partial[POSE_INDICES.leftWrist].visibility = 0.25
    partial[POSE_INDICES.rightWrist].presence = 0.3

    const frame = extractPoseTrackingFrame(makePoseResult([partial]))
    expect(frame.hasPose).toBe(true)
    expect(frame.pose?.head).not.toBeNull()
    expect(frame.pose?.leftWrist).toBeNull()
    expect(frame.pose?.rightWrist).toBeNull()
  })

  it('returns an empty frame for invalid poseIndex or non-finite coordinates', () => {
    const person = makeFakePoseLandmarks()
    expect(extractPoseTrackingFrame(makePoseResult([person]), { poseIndex: -1 })).toEqual(
      EMPTY_POSE_TRACKING_FRAME,
    )
    expect(extractPoseTrackingFrame(makePoseResult([person]), { poseIndex: 1 })).toEqual(
      EMPTY_POSE_TRACKING_FRAME,
    )

    const allNan = makeFakePoseLandmarks(0.9).map((lm) => ({ ...lm, x: Number.NaN }))
    expect(extractPoseTrackingFrame(makePoseResult([allNan]))).toEqual(
      EMPTY_POSE_TRACKING_FRAME,
    )
  })
})
