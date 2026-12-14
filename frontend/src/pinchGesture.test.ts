import { describe, expect, it } from 'vitest'
import {
  HAND_LANDMARK_COUNT,
  INDEX_FINGER_TIP_INDEX,
  THUMB_TIP_INDEX,
  type TrackedHand,
} from './handLandmarks'
import {
  computePinchMetrics,
  distance2D,
  MIDDLE_MCP_INDEX,
  nextPinchState,
  WRIST_INDEX,
} from './pinchGesture'

function makeHandWithScaleAndTipDistance(
  handScale: number,
  tipDistance: number,
): TrackedHand {
  const landmarks = Array.from({ length: HAND_LANDMARK_COUNT }, () => ({
    x: 0.5,
    y: 0.5,
  }))

  landmarks[WRIST_INDEX] = { x: 0.5, y: 0.5 + handScale }
  landmarks[MIDDLE_MCP_INDEX] = { x: 0.5, y: 0.5 }
  landmarks[THUMB_TIP_INDEX] = { x: 0.5, y: 0.5 }
  landmarks[INDEX_FINGER_TIP_INDEX] = { x: 0.5 + tipDistance, y: 0.5 }

  return {
    landmarks,
    thumbTip: landmarks[THUMB_TIP_INDEX],
    indexTip: landmarks[INDEX_FINGER_TIP_INDEX],
    handedness: 'Right',
    confidence: 0.95,
  }
}

describe('distance2D & computePinchMetrics', () => {
  it('computes Euclidean distance and normalizes by hand scale', () => {
    expect(distance2D({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)

    const farHand = makeHandWithScaleAndTipDistance(0.1, 0.03)
    const closeHand = makeHandWithScaleAndTipDistance(0.4, 0.12)

    const farMetrics = computePinchMetrics(farHand)
    const closeMetrics = computePinchMetrics(closeHand)

    expect(farMetrics).not.toBeNull()
    expect(closeMetrics).not.toBeNull()
    expect(farMetrics?.normalizedDistance).toBeCloseTo(0.3)
    expect(closeMetrics?.normalizedDistance).toBeCloseTo(0.3)
  })

  it('returns null for missing hand, degenerate hand scale, or non-finite coordinates', () => {
    expect(computePinchMetrics(null)).toBeNull()
    expect(computePinchMetrics(undefined)).toBeNull()

    const zeroScaleHand = makeHandWithScaleAndTipDistance(0, 0.05)
    expect(computePinchMetrics(zeroScaleHand)).toBeNull()

    const tinyScaleHand = makeHandWithScaleAndTipDistance(0.0001, 0.00002)
    expect(computePinchMetrics(tinyScaleHand)).toBeNull()

    const nanHand = makeHandWithScaleAndTipDistance(0.2, Number.NaN)
    expect(computePinchMetrics(nanHand)).toBeNull()
  })
})

describe('nextPinchState hysteresis and edge transitions', () => {
  it('starts pinching at or below start threshold and releases at or above release threshold', () => {
    const openHand = makeHandWithScaleAndTipDistance(0.2, 0.08) // ratio = 0.40
    const pinchedHand = makeHandWithScaleAndTipDistance(0.2, 0.06) // ratio = 0.30
    const releasedHand = makeHandWithScaleAndTipDistance(0.2, 0.11) // ratio = 0.55

    const stillOpen = nextPinchState('open', openHand)
    expect(stillOpen.phase).toBe('open')
    expect(stillOpen.event).toBe('none')

    const started = nextPinchState('open', pinchedHand)
    expect(started.phase).toBe('pinching')
    expect(started.event).toBe('start')

    const held = nextPinchState('pinching', pinchedHand)
    expect(held.phase).toBe('pinching')
    expect(held.event).toBe('hold')

    const released = nextPinchState('pinching', releasedHand)
    expect(released.phase).toBe('open')
    expect(released.event).toBe('release')
  })

  it('prevents flapping during jitter inside the hysteresis deadband (0.35..0.50)', () => {
    const deadbandRatios = [0.36, 0.48, 0.38, 0.49, 0.351]

    // While open, jittering above 0.35 never triggers start
    let phase: 'open' | 'pinching' | 'lost' = 'open'
    for (const ratio of deadbandRatios) {
      const result = nextPinchState(phase, makeHandWithScaleAndTipDistance(1, ratio))
      phase = result.phase
      expect(phase).toBe('open')
      expect(result.event).toBe('none')
    }

    // Enter pinch cleanly
    const startResult = nextPinchState(phase, makeHandWithScaleAndTipDistance(1, 0.34))
    phase = startResult.phase
    expect(phase).toBe('pinching')
    expect(startResult.event).toBe('start')

    // While pinching, jittering below 0.50 stays pinching (hold)
    for (const ratio of deadbandRatios) {
      const result = nextPinchState(phase, makeHandWithScaleAndTipDistance(1, ratio))
      phase = result.phase
      expect(phase).toBe('pinching')
      expect(result.event).toBe('hold')
    }

    // Crossing 0.50 finally releases
    const releaseResult = nextPinchState(phase, makeHandWithScaleAndTipDistance(1, 0.5))
    expect(releaseResult.phase).toBe('open')
    expect(releaseResult.event).toBe('release')
  })

  it('handles missing hand and degenerate scale safely across open and pinching phases', () => {
    const lostFromOpen = nextPinchState('open', null)
    expect(lostFromOpen).toEqual({ phase: 'lost', event: 'none', metrics: null })

    const lostFromPinch = nextPinchState('pinching', null)
    expect(lostFromPinch).toEqual({ phase: 'lost', event: 'lost', metrics: null })

    const degenerateHand = makeHandWithScaleAndTipDistance(0, 0)
    expect(nextPinchState('pinching', degenerateHand)).toEqual({
      phase: 'lost',
      event: 'lost',
      metrics: null,
    })

    // Recovering from lost with an open hand goes back to open without starting a stroke
    const recoveredOpen = nextPinchState('lost', makeHandWithScaleAndTipDistance(0.2, 0.12))
    expect(recoveredOpen.phase).toBe('open')
    expect(recoveredOpen.event).toBe('none')

    // Recovering from lost while already pinched starts cleanly
    const recoveredPinch = nextPinchState('lost', makeHandWithScaleAndTipDistance(0.2, 0.05))
    expect(recoveredPinch.phase).toBe('pinching')
    expect(recoveredPinch.event).toBe('start')
  })
})
