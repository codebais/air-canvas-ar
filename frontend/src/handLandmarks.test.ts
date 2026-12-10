import { describe, expect, it } from 'vitest'
import {
  extractHandDebugSample,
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

describe('extractHandDebugSample', () => {
  it('returns null when result is empty or has zero hands', () => {
    expect(extractHandDebugSample(null)).toBeNull()
    expect(extractHandDebugSample(undefined)).toBeNull()
    expect(
      extractHandDebugSample({
        landmarks: [],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toBeNull()
  })

  it('returns null when a hand has fewer than 21 landmarks or invalid points', () => {
    const incomplete = makeFakeLandmarks().slice(0, 10)
    expect(
      extractHandDebugSample({
        landmarks: [incomplete],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toBeNull()

    const withNan = makeFakeLandmarks()
    withNan[INDEX_FINGER_TIP_INDEX] = { x: Number.NaN, y: 0.5, z: 0, visibility: 1 }
    expect(
      extractHandDebugSample({
        landmarks: [withNan],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toBeNull()
  })

  it('extracts thumb tip (4), index tip (8), handedness, and confidence', () => {
    const landmarks = makeFakeLandmarks()
    landmarks[THUMB_TIP_INDEX] = { x: 0.25, y: 0.65, z: 0, visibility: 1 }
    landmarks[INDEX_FINGER_TIP_INDEX] = { x: 0.4, y: 0.3, z: 0, visibility: 1 }

    const result: HandLandmarkerResult = {
      landmarks: [landmarks],
      worldLandmarks: [],
      handedness: [[{ score: 0.96, index: 0, categoryName: 'Right', displayName: 'Right' }]],
      handednesses: [],
    }

    expect(extractHandDebugSample(result)).toEqual({
      thumbTip: { x: 0.25, y: 0.65 },
      indexTip: { x: 0.4, y: 0.3 },
      handedness: 'Right',
      confidence: 0.96,
    })
  })

  it('falls back cleanly when handedness metadata is missing', () => {
    const landmarks = makeFakeLandmarks()

    const result: HandLandmarkerResult = {
      landmarks: [landmarks],
      worldLandmarks: [],
      handedness: [],
      handednesses: [],
    }

    expect(extractHandDebugSample(result)).toEqual({
      thumbTip: { x: 0.04, y: 0.08 },
      indexTip: { x: 0.08, y: 0.16 },
      handedness: 'Unknown',
      confidence: null,
    })
  })
})
