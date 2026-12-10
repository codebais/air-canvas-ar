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

  it('falls back cleanly when handedness metadata is missing or invalid', () => {
    const landmarks = makeFakeLandmarks()

    const missingHandedness: HandLandmarkerResult = {
      landmarks: [landmarks],
      worldLandmarks: [],
      handedness: [],
      handednesses: [],
    }

    const frame = extractHandTrackingFrame(missingHandedness)
    expect(frame.hasHand).toBe(true)
    expect(frame.hand?.handedness).toBe('Unknown')
    expect(frame.hand?.confidence).toBeNull()

    const invalidCategory: HandLandmarkerResult = {
      landmarks: [landmarks],
      worldLandmarks: [],
      handedness: [[{ score: Number.NaN, index: 0, categoryName: '', displayName: '' }]],
      handednesses: [],
    }

    const fallbackFrame = extractHandTrackingFrame(invalidCategory)
    expect(fallbackFrame.hasHand).toBe(true)
    expect(fallbackFrame.hand?.handedness).toBe('Unknown')
    expect(fallbackFrame.hand?.confidence).toBeNull()
  })

  it('returns an empty frame for invalid or out-of-range handIndex', () => {
    const result: HandLandmarkerResult = {
      landmarks: [makeFakeLandmarks()],
      worldLandmarks: [],
      handedness: [],
      handednesses: [],
    }

    expect(extractHandTrackingFrame(result, -1)).toEqual(EMPTY_HAND_TRACKING_FRAME)
    expect(extractHandTrackingFrame(result, 0.5)).toEqual(EMPTY_HAND_TRACKING_FRAME)
    expect(extractHandTrackingFrame(result, Number.NaN)).toEqual(EMPTY_HAND_TRACKING_FRAME)
    expect(extractHandTrackingFrame(result, 1)).toEqual(EMPTY_HAND_TRACKING_FRAME)
  })

  it('returns an empty frame if any slot in the 21 landmarks is missing or Infinity', () => {
    const sparse = makeFakeLandmarks()
    // Simulate a missing landmark slot even though length stays 21.
    delete (sparse as unknown[])[12]

    expect(
      extractHandTrackingFrame({
        landmarks: [sparse],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toEqual(EMPTY_HAND_TRACKING_FRAME)

    const withInfinity = makeFakeLandmarks()
    withInfinity[0] = { x: 0.5, y: Number.POSITIVE_INFINITY, z: 0, visibility: 1 }

    expect(
      extractHandTrackingFrame({
        landmarks: [withInfinity],
        worldLandmarks: [],
        handedness: [],
        handednesses: [],
      }),
    ).toEqual(EMPTY_HAND_TRACKING_FRAME)

    expect(extractHandTrackingFrame({} as HandLandmarkerResult)).toEqual(
      EMPTY_HAND_TRACKING_FRAME,
    )
  })

  it('selects only one hand from multiple detected hands', () => {
    const firstHand = makeFakeLandmarks()
    firstHand[INDEX_FINGER_TIP_INDEX] = { x: 0.2, y: 0.3, z: 0, visibility: 1 }

    const secondHand = makeFakeLandmarks()
    secondHand[INDEX_FINGER_TIP_INDEX] = { x: 0.8, y: 0.7, z: 0, visibility: 1 }

    const twoHandsResult: HandLandmarkerResult = {
      landmarks: [firstHand, secondHand],
      worldLandmarks: [],
      handedness: [
        [{ score: 0.91, index: 0, categoryName: 'Left', displayName: 'Left' }],
        [{ score: 0.98, index: 1, categoryName: 'Right', displayName: 'Right' }],
      ],
      handednesses: [],
    }

    const defaultSelected = extractHandTrackingFrame(twoHandsResult)
    expect(defaultSelected.hand?.indexTip).toEqual({ x: 0.2, y: 0.3 })
    expect(defaultSelected.hand?.handedness).toBe('Left')

    const secondSelected = extractHandTrackingFrame(twoHandsResult, 1)
    expect(secondSelected.hand?.indexTip).toEqual({ x: 0.8, y: 0.7 })
    expect(secondSelected.hand?.handedness).toBe('Right')
    expect(secondSelected.hand?.confidence).toBe(0.98)
  })
})
