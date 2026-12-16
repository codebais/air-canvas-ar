import { describe, expect, it } from 'vitest'
import {
  HAND_LANDMARK_COUNT,
  INDEX_FINGER_TIP_INDEX,
  THUMB_TIP_INDEX,
  type TrackedHand,
} from './handLandmarks'
import { createPinchDrawingController } from './pinchDrawingController'
import { MIDDLE_MCP_INDEX, WRIST_INDEX } from './pinchGesture'
import { createStrokeSession } from './strokeModel'

function makeHand(ratio: number, tipX: number, tipY: number, handScale = 0.2): TrackedHand {
  const landmarks = Array.from({ length: HAND_LANDMARK_COUNT }, () => ({
    x: tipX,
    y: tipY,
  }))

  landmarks[WRIST_INDEX] = { x: tipX, y: tipY + handScale }
  landmarks[MIDDLE_MCP_INDEX] = { x: tipX, y: tipY }
  landmarks[THUMB_TIP_INDEX] = { x: tipX + handScale * ratio, y: tipY }
  landmarks[INDEX_FINGER_TIP_INDEX] = { x: tipX, y: tipY }

  return {
    landmarks,
    thumbTip: landmarks[THUMB_TIP_INDEX],
    indexTip: landmarks[INDEX_FINGER_TIP_INDEX],
    handedness: 'Right',
    confidence: 0.95,
  }
}

describe('createPinchDrawingController', () => {
  it('creates separate strokes across multiple pinches', () => {
    const controller = createPinchDrawingController({
      smoothing: { windowSize: 1, minDistance: 0 },
    })
    const session = createStrokeSession()

    const actions = {
      beginStroke: () => session.beginStroke({ color: '#14b8a6', width: 10 }),
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    // Pinch 1
    const hand1Start = makeHand(0.25, 0.2, 0.3)
    const hand1Move = makeHand(0.3, 0.4, 0.35)
    const hand1Release = makeHand(0.6, 0.45, 0.4)

    controller.step(hand1Start, hand1Start.indexTip, actions)
    controller.step(hand1Move, hand1Move.indexTip, actions)
    controller.step(hand1Release, hand1Release.indexTip, actions)

    // Pinch 2
    const hand2Start = makeHand(0.2, 0.7, 0.6)
    const hand2Release = makeHand(0.55, 0.75, 0.65)

    controller.step(hand2Start, hand2Start.indexTip, actions)
    controller.step(hand2Release, hand2Release.indexTip, actions)

    const completed = session.getCompletedStrokes()
    expect(completed).toHaveLength(2)
    expect(completed[0].points).toEqual([
      { x: 0.2, y: 0.3 },
      { x: 0.4, y: 0.35 },
    ])
    expect(completed[1].points).toEqual([{ x: 0.7, y: 0.6 }])
  })

  it('finalizes active stroke on tracking loss so reappearing pinched creates no jump line', () => {
    const controller = createPinchDrawingController({
      smoothing: { windowSize: 1, minDistance: 0 },
    })
    const session = createStrokeSession()

    const actions = {
      beginStroke: () => session.beginStroke(),
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    // Pinch at left side
    const h1 = makeHand(0.25, 0.15, 0.2)
    const h2 = makeHand(0.28, 0.25, 0.25)
    controller.step(h1, h1.indexTip, actions)
    controller.step(h2, h2.indexTip, actions)

    // Tracking drops mid-pinch
    const lostState = controller.step(null, null, actions)
    expect(lostState.event).toBe('lost')
    expect(lostState.phase).toBe('lost')
    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toHaveLength(1)

    // Hand reappears far away while still pinched
    const h3 = makeHand(0.25, 0.85, 0.8)
    const h4 = makeHand(0.6, 0.9, 0.85)
    const restarted = controller.step(h3, h3.indexTip, actions)
    expect(restarted.event).toBe('start')
    controller.step(h4, h4.indexTip, actions)

    const strokes = session.getCompletedStrokes()
    expect(strokes).toHaveLength(2)
    expect(strokes[0].points).toEqual([
      { x: 0.15, y: 0.2 },
      { x: 0.25, y: 0.25 },
    ])
    expect(strokes[1].points).toEqual([{ x: 0.85, y: 0.8 }])
  })

  it('handles degenerate hand scale and explicit interrupts without leaving dangling strokes', () => {
    const controller = createPinchDrawingController()
    const session = createStrokeSession()

    const actions = {
      beginStroke: () => session.beginStroke(),
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    // Pinch then interrupt (e.g. camera stopped or toggle switched off)
    const pinched = makeHand(0.25, 0.3, 0.3)
    controller.step(pinched, pinched.indexTip, actions)
    controller.interrupt(actions)

    expect(controller.getPhase()).toBe('open')
    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toHaveLength(1)

    // Degenerate scale mid-pinch finalizes cleanly
    controller.step(pinched, pinched.indexTip, actions)
    const degenerate = makeHand(0.25, 0.5, 0.5, 0)
    const state = controller.step(degenerate, null, actions)

    expect(state.event).toBe('lost')
    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toHaveLength(2)
  })

  it('discards empty strokes if tracking is lost before any valid artwork point arrives', () => {
    const controller = createPinchDrawingController()
    const session = createStrokeSession()

    const actions = {
      beginStroke: () => session.beginStroke(),
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    const pinched = makeHand(0.25, 0.3, 0.3)
    controller.step(pinched, null, actions)
    controller.step(null, null, actions)

    expect(session.getActiveStroke()).toBeNull()
    expect(session.getCompletedStrokes()).toEqual([])
  })

  it('resets smoothing buffer on new stroke so previous stroke endpoint never pulls the next stroke', () => {
    const controller = createPinchDrawingController({
      smoothing: { windowSize: 4, minDistance: 0 },
    })
    const session = createStrokeSession()

    const actions = {
      beginStroke: () => session.beginStroke(),
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    // Stroke 1 ends near (0.9, 0.9)
    const h1 = makeHand(0.25, 0.8, 0.8)
    const h2 = makeHand(0.25, 0.9, 0.9)
    const hRelease = makeHand(0.6, 0.9, 0.9)
    controller.step(h1, h1.indexTip, actions)
    controller.step(h2, h2.indexTip, actions)
    controller.step(hRelease, hRelease.indexTip, actions)

    // Stroke 2 begins at (0.1, 0.1) -> first point must stay exactly (0.1, 0.1)
    const h3 = makeHand(0.25, 0.1, 0.1)
    const h3Release = makeHand(0.6, 0.1, 0.1)
    controller.step(h3, h3.indexTip, actions)
    controller.step(h3Release, h3Release.indexTip, actions)

    const strokes = session.getCompletedStrokes()
    expect(strokes).toHaveLength(2)
    expect(strokes[1].points[0]).toEqual({ x: 0.1, y: 0.1 })
  })

  it('clears completed and active artwork cleanly and starts fresh on next pinch', () => {
    const controller = createPinchDrawingController({
      smoothing: { windowSize: 4, minDistance: 0 },
    })
    const session = createStrokeSession()

    const actions = {
      beginStroke: () => session.beginStroke({ color: '#ec4899', width: 12 }),
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    // Completed stroke 1 + active stroke 2 in progress
    const s1Start = makeHand(0.25, 0.2, 0.2)
    const s1End = makeHand(0.6, 0.25, 0.25)
    controller.step(s1Start, s1Start.indexTip, actions)
    controller.step(s1End, s1End.indexTip, actions)

    const s2Active = makeHand(0.25, 0.75, 0.75)
    controller.step(s2Active, s2Active.indexTip, actions)
    expect(session.getCompletedStrokes()).toHaveLength(1)
    expect(session.getActiveStroke()).not.toBeNull()

    // Clear resets both controller state and stroke session state
    controller.reset()
    const clearSummary = session.clearAll()

    expect(clearSummary).toEqual({
      clearedCompletedCount: 1,
      hadActiveStroke: true,
    })
    expect(controller.getPhase()).toBe('open')
    expect(session.getCompletedStrokes()).toEqual([])
    expect(session.getActiveStroke()).toBeNull()

    // Next pinch after clearing starts cleanly at stroke-1 with no old smoothing bias
    const freshStart = makeHand(0.25, 0.1, 0.15)
    const freshRelease = makeHand(0.6, 0.12, 0.18)
    controller.step(freshStart, freshStart.indexTip, actions)
    controller.step(freshRelease, freshRelease.indexTip, actions)

    const newCompleted = session.getCompletedStrokes()
    expect(newCompleted).toHaveLength(1)
    expect(newCompleted[0].id).toBe('stroke-1')
    expect(newCompleted[0].points).toEqual([{ x: 0.1, y: 0.15 }])
  })
})
