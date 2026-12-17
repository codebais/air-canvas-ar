import { test as base, describe, expect } from 'vitest'
import { freezeBrushStyle, type BrushSettings } from './brushSettings'
import {
  HAND_LANDMARK_COUNT,
  INDEX_FINGER_TIP_INDEX,
  THUMB_TIP_INDEX,
  type TrackedHand,
} from './handLandmarks'
import {
  createPinchDrawingController,
  type StrokeDrawActions,
} from './pinchDrawingController'
import { MIDDLE_MCP_INDEX, WRIST_INDEX } from './pinchGesture'
import { createStrokeSession } from './strokeModel'
import { scaleStrokeToStage } from './strokeRenderer'
import { mapVideoPointToNormalizedStage, type Size2D } from './videoGeometry'

interface GestureHarness {
  stageSize: Size2D
  videoSize: Size2D
  controller: ReturnType<typeof createPinchDrawingController>
  session: ReturnType<typeof createStrokeSession>
  setBrush: (next: Partial<BrushSettings>) => void
  feedVideoHand: (
    hand: TrackedHand | null,
  ) => ReturnType<ReturnType<typeof createPinchDrawingController>['step']>
  getActions: () => StrokeDrawActions
}

function makeVideoHand(
  ratio: number,
  tipX: number,
  tipY: number,
  handScale = 0.2,
): TrackedHand {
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
    confidence: 0.96,
  }
}

const gestureTest = base.extend<{
  stageSize: Size2D
  videoSize: Size2D
  harness: GestureHarness
}>({
  stageSize: { width: 960, height: 540 },
  videoSize: { width: 640, height: 480 },
  harness: async ({ stageSize, videoSize }, provideFixture) => {
    const controller = createPinchDrawingController({
      smoothing: { windowSize: 1, minDistance: 0 },
    })
    const session = createStrokeSession()
    let currentBrush = freezeBrushStyle({ color: '#14b8a6', width: 10 })

    const actions: StrokeDrawActions = {
      beginStroke: () => {
        session.beginStroke(freezeBrushStyle(currentBrush))
      },
      appendPoint: session.appendPoint,
      finalizeStroke: session.finalizeStroke,
    }

    await provideFixture({
      stageSize,
      videoSize,
      controller,
      session,
      setBrush: (next) => {
        currentBrush = freezeBrushStyle({ ...currentBrush, ...next })
      },
      feedVideoHand: (hand) => {
        const artworkPoint = hand
          ? mapVideoPointToNormalizedStage(hand.indexTip, videoSize, stageSize)
          : null
        return controller.step(hand, artworkPoint, actions)
      },
      getActions: () => actions,
    })

    controller.reset()
    session.clearAll()
  },
})

describe('Week 3 deterministic geometry + gesture regression suite', () => {
  gestureTest(
    'maps mirrored 4:3 webcam coordinates across 16:9 stage and freezes brush per stroke',
    ({ harness }) => {
      harness.setBrush({ color: '#3b82f6', width: 16 })

      // Start Stroke 1 at video x=0.2, y=0.4 (mirrors + pillarboxes to 0.725, 0.4)
      harness.feedVideoHand(makeVideoHand(0.25, 0.2, 0.4))

      // Changing brush mid-stroke must not mutate Stroke 1
      harness.setBrush({ color: '#f97316', width: 6 })
      harness.feedVideoHand(makeVideoHand(0.28, 0.5, 0.5))
      harness.feedVideoHand(makeVideoHand(0.6, 0.5, 0.5))

      // Draw Stroke 2 with the updated Orange 6px brush
      harness.feedVideoHand(makeVideoHand(0.22, 0.8, 0.2))
      harness.feedVideoHand(makeVideoHand(0.62, 0.8, 0.2))

      const strokes = harness.session.getCompletedStrokes()
      expect(strokes).toHaveLength(2)

      expect(strokes[0].color).toBe('#3b82f6')
      expect(strokes[0].width).toBe(16)
      expect(strokes[0].points[0].x).toBeCloseTo(0.725, 10)
      expect(strokes[0].points[0].y).toBeCloseTo(0.4, 10)

      expect(strokes[1].color).toBe('#f97316')
      expect(strokes[1].width).toBe(6)
      expect(strokes[1].points[0].x).toBeCloseTo(0.275, 10)
      expect(strokes[1].points[0].y).toBeCloseTo(0.2, 10)

      // Scaling to stage and half-size stage preserves exact projected geometry
      const fullScaled = scaleStrokeToStage(strokes[0], harness.stageSize)
      const halfScaled = scaleStrokeToStage(strokes[0], { width: 480, height: 270 })
      expect(fullScaled?.points[0]).toEqual({ x: 696, y: 216 })
      expect(halfScaled?.points[0]).toEqual({ x: 348, y: 108 })
    },
  )

  gestureTest(
    'prevents stray dots when artwork is cleared while the user is still pinching',
    ({ harness }) => {
      // User draws a stroke and keeps fingers pinched
      harness.feedVideoHand(makeVideoHand(0.25, 0.3, 0.3))
      harness.feedVideoHand(makeVideoHand(0.26, 0.4, 0.4))
      expect(harness.session.getActiveStroke()).not.toBeNull()

      // Clear clicked while hand remains pinched in front of camera
      harness.controller.reset({ waitForOpen: true })
      harness.session.clearAll()

      // Still-pinched frames right after clear must not start a stray stroke
      const blocked1 = harness.feedVideoHand(makeVideoHand(0.24, 0.42, 0.42))
      const blocked2 = harness.feedVideoHand(makeVideoHand(0.25, 0.45, 0.45))
      expect(blocked1.phase).toBe('open')
      expect(blocked1.event).toBe('none')
      expect(blocked2.event).toBe('none')
      expect(harness.session.getActiveStroke()).toBeNull()
      expect(harness.session.getCompletedStrokes()).toEqual([])

      // Once hand opens, next pinch draws normally
      const released = harness.feedVideoHand(makeVideoHand(0.65, 0.45, 0.45))
      expect(released.phase).toBe('open')

      const restarted = harness.feedVideoHand(makeVideoHand(0.22, 0.6, 0.6))
      expect(restarted.event).toBe('start')
      harness.feedVideoHand(makeVideoHand(0.6, 0.65, 0.65))

      const completed = harness.session.getCompletedStrokes()
      expect(completed).toHaveLength(1)
      expect(completed[0].id).toBe('stroke-1')
    },
  )

  gestureTest(
    'allows immediate drawing after clear once the hand leaves view and returns pinched',
    ({ harness }) => {
      harness.feedVideoHand(makeVideoHand(0.25, 0.25, 0.25))
      harness.controller.reset({ waitForOpen: true })
      harness.session.clearAll()

      // Hand drops out of camera view -> waitForOpen clears automatically
      const absent = harness.feedVideoHand(null)
      expect(absent.phase).toBe('lost')

      // Returning already pinched starts cleanly without requiring an extra release cycle
      const returnedPinch = harness.feedVideoHand(makeVideoHand(0.24, 0.5, 0.5))
      expect(returnedPinch.event).toBe('start')
      harness.feedVideoHand(makeVideoHand(0.6, 0.55, 0.55))

      expect(harness.session.getCompletedStrokes()).toHaveLength(1)
    },
  )

  gestureTest(
    'holds stroke steady inside hysteresis deadband and isolates stop/restart interruptions',
    ({ harness }) => {
      harness.controller.setSmoothingConfig({ windowSize: 3, minDistance: 0.01 })

      // Start pinch cleanly
      expect(harness.feedVideoHand(makeVideoHand(0.28, 0.3, 0.4)).event).toBe(
        'start',
      )

      // Deadband jitter (0.38..0.48) never drops or splits the active stroke
      expect(harness.feedVideoHand(makeVideoHand(0.42, 0.4, 0.4)).event).toBe(
        'hold',
      )
      expect(harness.feedVideoHand(makeVideoHand(0.48, 0.5, 0.4)).event).toBe(
        'hold',
      )
      expect(harness.session.getCompletedStrokes()).toHaveLength(0)
      expect(harness.session.getActiveStroke()).not.toBeNull()

      // Simulated camera stop (interrupt) finalizes Stroke 1 cleanly
      harness.controller.interrupt(harness.getActions())
      expect(harness.controller.getPhase()).toBe('open')
      expect(harness.session.getCompletedStrokes()).toHaveLength(1)

      // Camera restart with an open hand keeps Stroke 1 isolated
      const onRestart = harness.feedVideoHand(makeVideoHand(0.65, 0.7, 0.7))
      expect(onRestart.event).toBe('none')
      expect(harness.session.getCompletedStrokes()).toHaveLength(1)
    },
  )
})
