import type { TrackedHand } from './handLandmarks'
import {
  nextPinchState,
  type PinchPhase,
  type PinchState,
  type PinchThresholds,
} from './pinchGesture'
import { createStrokeSampler, type PointSmoothingConfig } from './pointSmoother'
import type { Point2D } from './videoGeometry'

export interface StrokeDrawActions {
  beginStroke: () => void
  appendPoint: (point: Point2D) => boolean
  finalizeStroke: () => void
}

export interface PinchDrawingControllerOptions {
  thresholds?: PinchThresholds
  smoothing?: PointSmoothingConfig
}

export interface ResetControllerOptions {
  waitForOpen?: boolean
}

export function createPinchDrawingController(
  options: PinchDrawingControllerOptions = {},
) {
  const thresholds = options.thresholds ?? {}
  const sampler = createStrokeSampler(options.smoothing)
  let phase: PinchPhase = 'open'
  let waitingForReleaseAfterReset = false

  const step = (
    hand: TrackedHand | null | undefined,
    artworkPoint: Point2D | null,
    actions: StrokeDrawActions,
  ): PinchState => {
    const next = nextPinchState(phase, hand, thresholds)

    // Guard against drawing stray dots right after Clear/re-enable while still pinched.
    if (waitingForReleaseAfterReset) {
      if (next.phase === 'pinching') {
        phase = 'open'
        return {
          phase: 'open',
          event: 'none',
          metrics: next.metrics,
        }
      }
      waitingForReleaseAfterReset = false
    }

    phase = next.phase

    if (next.event === 'start') {
      sampler.reset()
      actions.beginStroke()
      if (artworkPoint) {
        const sampled = sampler.push(artworkPoint)
        if (sampled) {
          actions.appendPoint(sampled)
        }
      }
      return next
    }

    if (next.event === 'hold') {
      if (artworkPoint) {
        const sampled = sampler.push(artworkPoint)
        if (sampled) {
          actions.appendPoint(sampled)
        }
      }
      return next
    }

    // Tracking-loss rule: finalize any active stroke up to the last valid point
    // so reappearing elsewhere never joins across the gap.
    if (next.event === 'release' || next.event === 'lost') {
      sampler.reset()
      actions.finalizeStroke()
    }

    return next
  }

  const interrupt = (
    actions: StrokeDrawActions,
    interruptOptions: ResetControllerOptions = {},
  ): void => {
    if (phase === 'pinching') {
      actions.finalizeStroke()
    }
    sampler.reset()
    phase = 'open'
    waitingForReleaseAfterReset = interruptOptions.waitForOpen ?? false
  }

  const reset = (resetOptions: ResetControllerOptions = {}): void => {
    sampler.reset()
    phase = 'open'
    waitingForReleaseAfterReset = resetOptions.waitForOpen ?? false
  }

  const setSmoothingConfig = (config: PointSmoothingConfig): void => {
    sampler.reconfigure(config)
  }

  const getPhase = (): PinchPhase => phase

  return {
    step,
    interrupt,
    reset,
    setSmoothingConfig,
    getPhase,
  }
}
