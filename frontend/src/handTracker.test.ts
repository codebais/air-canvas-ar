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
  HandLandmarker: {
    createFromOptions: mockCreateFromOptions,
  },
}))

import {
  acquireSharedHandLandmarker,
  disposeSharedHandLandmarker,
  releaseSharedHandLandmarker,
} from './handTracker'

describe('handTracker resource lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockClose.mockClear()
    mockCreateFromOptions.mockClear()
    mockForVisionTasks.mockClear()
  })

  afterEach(async () => {
    await disposeSharedHandLandmarker()
    vi.useRealTimers()
  })

  it('loads the model only once when acquired across StrictMode remounts', async () => {
    const firstPromise = acquireSharedHandLandmarker()
    releaseSharedHandLandmarker()
    const secondPromise = acquireSharedHandLandmarker()

    await vi.runAllTimersAsync()
    const [first, second] = await Promise.all([firstPromise, secondPromise])

    expect(first).toBe(second)
    expect(mockForVisionTasks).toHaveBeenCalledTimes(1)
    expect(mockCreateFromOptions).toHaveBeenCalledTimes(1)
    expect(mockClose).not.toHaveBeenCalled()
  })

  it('closes the model after real teardown when no remount occurs', async () => {
    await acquireSharedHandLandmarker()
    releaseSharedHandLandmarker()

    await vi.runAllTimersAsync()

    expect(mockClose).toHaveBeenCalledTimes(1)
  })
})