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

    // Tracking-loss rule: finalize any active stroke up to the last valid point
    // so reappearing elsewhere never joins across the gap.
    if (next.event === 'release' || next.event === 'lost') {
      actions.finalizeStroke()
    }

    return next
  }

  const interrupt = (actions: StrokeDrawActions): void => {
    if (phase === 'pinching') {
      actions.finalizeStroke()
    }
    phase = 'open'
  }

  const reset = (): void => {
    phase = 'open'
  }

  const getPhase = (): PinchPhase => phase

  return {
    step,
    interrupt,
    reset,
    getPhase,
  }
}
