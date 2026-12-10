import { describe, expect, it } from 'vitest'
import {
  EMPTY_HAND_TRACKING_FRAME,
  extractHandTrackingFrame,
  HAND_LANDMARK_COUNT,
  INDEX_FINGER_TIP_INDEX,
  THUMB_TIP_INDEX,
} from './handLandmarks'
import type { HandLandmarkerResult } from './handTracker'

function makeFakeLandmarks() {
  return Array.from({ length: HAND_LANDMARK_COUNT }, (_, index) => ({
    x: index * 0.01,
    y: index * 0.02,
    z: 0,
    visibility: 1,
  }))
}

describe('extractHandTrackingFrame', () => {
  it('returns an empty frame when result is missing or has zero hands', () => {
    expect(extractHandTrackingFrame(null)).toEqual(EMPTY_HAND_TRACKING_FRAME)
    expect(extractHandTrackingFrame(undefined)).toEqual(EMPTY_HAND_TRACKING_FRAME)
    expect(
      extractHandTrackingFrame({
        landmarks: [],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toEqual(EMPTY_HAND_TRACKING_FRAME)
  })

  it('returns an empty frame when landmarks are incomplete or invalid', () => {
    const incomplete = makeFakeLandmarks().slice(0, 10)
    expect(
      extractHandTrackingFrame({
        landmarks: [incomplete],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toEqual(EMPTY_HAND_TRACKING_FRAME)

    const withNan = makeFakeLandmarks()
    withNan[INDEX_FINGER_TIP_INDEX] = { x: Number.NaN, y: 0.5, z: 0, visibility: 1 }
    expect(
      extractHandTrackingFrame({
        landmarks: [withNan],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toEqual(EMPTY_HAND_TRACKING_FRAME)
  })

  it('extracts 21 typed landmarks, thumb tip (4), index tip (8), handedness, and confidence', () => {
    const landmarks = makeFakeLandmarks()
    landmarks[THUMB_TIP_INDEX] = { x: 0.25, y: 0.65, z: 0, visibility: 1 }
    landmarks[INDEX_FINGER_TIP_INDEX] = { x: 0.4, y: 0.3, z: 0, visibility: 1 }

    const result: HandLandmarkerResult = {
      landmarks: [landmarks],
      worldLandmarks: [],
      handedness: [[{ score: 0.96, index: 0, categoryName: 'Right', displayName: 'Right' }]],
      handednesses: [],
    }

    const frame = extractHandTrackingFrame(result)
    expect(frame.hasHand).toBe(true)
    expect(frame.hand?.landmarks).toHaveLength(HAND_LANDMARK_COUNT)
    expect(frame.hand?.thumbTip).toEqual({ x: 0.25, y: 0.65 })
    expect(frame.hand?.indexTip).toEqual({ x: 0.4, y: 0.3 })
    expect(frame.hand?.handedness).toBe('Right')
    expect(frame.hand?.confidence).toBe(0.96)
  })

  it('falls back cleanly when handedness metadata is missing', () => {
    const landmarks = makeFakeLandmarks()

    const result: HandLandmarkerResult = {
      landmarks: [landmarks],
      worldLandmarks: [],
      handedness: [],
      handednesses: [],
    }

    const frame = extractHandTrackingFrame(result)
    expect(frame.hasHand).toBe(true)
    expect(frame.hand?.handedness).toBe('Unknown')
    expect(frame.hand?.confidence).toBeNull()
  })
})
