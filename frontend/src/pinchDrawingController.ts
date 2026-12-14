import type { TrackedHand } from './handLandmarks'
import {
  nextPinchState,
  type PinchPhase,
  type PinchState,
  type PinchThresholds,
} from './pinchGesture'
import type { Point2D } from './videoGeometry'

export interface StrokeDrawActions {
  beginStroke: () => void
  appendPoint: (point: Point2D) => boolean
  finalizeStroke: () => void
}

export function createPinchDrawingController(thresholds: PinchThresholds = {}) {
  let phase: PinchPhase = 'open'

  const step = (
    hand: TrackedHand | null | undefined,
    artworkPoint: Point2D | null,
    actions: StrokeDrawActions,
  ): PinchState => {
    const next = nextPinchState(phase, hand, thresholds)
    phase = next.phase

    if (next.event === 'start') {
      actions.beginStroke()
      if (artworkPoint) {
        actions.appendPoint(artworkPoint)
      }
      return next
    }

    if (next.event === 'hold') {
      if (artworkPoint) {
        actions.appendPoint(artworkPoint)
      }
      return next
    }

    if (next.event === 'release') {
      actions.finalizeStroke()
    }

    return next
  }

  const getPhase = (): PinchPhase => phase

  return {
    step,
    getPhase,
  }
}
