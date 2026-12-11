import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockClose, mockCreateFromOptions, mockForVisionTasks } = vi.hoisted(() => {
  const mockClose = vi.fn()
  const mockCreateFromOptions = vi.fn(async () => ({ close: mockClose }))
  const mockForVisionTasks = vi.fn(async () => ({}))

  return { mockClose, mockCreateFromOptions, mockForVisionTasks }
})

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: {
    forVisionTasks: mockForVisionTasks,
  },
  PoseLandmarker: {
    createFromOptions: mockCreateFromOptions,
  },
}))

import {
  acquireSharedPoseLandmarker,
  disposeSharedPoseLandmarker,
  POSE_LANDMARKER_MODEL_PATH,
  releaseSharedPoseLandmarker,
} from './poseTracker'

describe('poseTracker resource lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockClose.mockClear()
    mockCreateFromOptions.mockClear()
    mockForVisionTasks.mockClear()
  })

  afterEach(async () => {
    await disposeSharedPoseLandmarker()
    vi.useRealTimers()
  })

  it('initializes PoseLandmarker once in VIDEO mode for one person across StrictMode remounts', async () => {
    const firstPromise = acquireSharedPoseLandmarker()
    releaseSharedPoseLandmarker()
    const secondPromise = acquireSharedPoseLandmarker()

    await vi.runAllTimersAsync()
    const [first, second] = await Promise.all([firstPromise, secondPromise])

    expect(first).toBe(second)
    expect(mockForVisionTasks).toHaveBeenCalledTimes(1)
    expect(mockCreateFromOptions).toHaveBeenCalledTimes(1)
    expect(mockCreateFromOptions).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        baseOptions: expect.objectContaining({
          modelAssetPath: POSE_LANDMARKER_MODEL_PATH,
        }),
        runningMode: 'VIDEO',
        numPoses: 1,
        outputSegmentationMasks: false,
      }),
    )
    expect(mockClose).not.toHaveBeenCalled()
  })

  it('closes PoseLandmarker after real teardown when no remount occurs', async () => {
    await acquireSharedPoseLandmarker()
    releaseSharedPoseLandmarker()

    await vi.runAllTimersAsync()

    expect(mockClose).toHaveBeenCalledTimes(1)
  })
})
