import { describe, expect, it } from 'vitest'
import {
  getHandModelErrorMessage,
  handModelReducer,
  initialHandModelState,
  type HandModelState,
} from './handModelState'

describe('handModelReducer', () => {
  it('moves from idle to loading on LOAD_START', () => {
    expect(handModelReducer(initialHandModelState, { type: 'LOAD_START' })).toEqual({
      status: 'loading',
      errorMessage: null,
    })
  })

  it('ignores LOAD_START when already loading or ready', () => {
    const loadingState: HandModelState = { status: 'loading', errorMessage: null }
    const readyState: HandModelState = { status: 'ready', errorMessage: null }

    expect(handModelReducer(loadingState, { type: 'LOAD_START' })).toBe(loadingState)
    expect(handModelReducer(readyState, { type: 'LOAD_START' })).toBe(readyState)
  })

  it('moves from loading to ready on LOAD_SUCCESS', () => {
    const loadingState: HandModelState = { status: 'loading', errorMessage: null }

    expect(handModelReducer(loadingState, { type: 'LOAD_SUCCESS' })).toEqual({
      status: 'ready',
      errorMessage: null,
    })
  })

  it('moves from loading to error on LOAD_FAILED and allows retry via LOAD_START', () => {
    const loadingState: HandModelState = { status: 'loading', errorMessage: null }
    const errorState = handModelReducer(loadingState, {
      type: 'LOAD_FAILED',
      message: 'Bad asset path',
    })

    expect(errorState).toEqual({
      status: 'error',
      errorMessage: 'Bad asset path',
    })

    expect(handModelReducer(errorState, { type: 'LOAD_START' })).toEqual({
      status: 'loading',
      errorMessage: null,
    })
  })

  it('ignores LOAD_SUCCESS or LOAD_FAILED when not loading', () => {
    expect(handModelReducer(initialHandModelState, { type: 'LOAD_SUCCESS' })).toBe(
      initialHandModelState,
    )
    expect(
      handModelReducer(initialHandModelState, { type: 'LOAD_FAILED', message: 'Late error' }),
    ).toBe(initialHandModelState)
  })
})

describe('getHandModelErrorMessage', () => {
  it('returns an actionable asset/network message for 404 or fetch failures', () => {
    expect(getHandModelErrorMessage(new Error('HTTP error: 404 for hand_landmarker.task'))).toContain(
      'Check the asset paths',
    )
    expect(getHandModelErrorMessage(new TypeError('Failed to fetch'))).toContain(
      'Check the asset paths',
    )
  })

  it('returns an actionable WASM message for WebAssembly errors', () => {
    expect(getHandModelErrorMessage(new Error('WebAssembly magic word mismatch'))).toContain(
      'WebAssembly runtime',
    )
  })

  it('returns an actionable WebGL message for GPU delegate errors', () => {
    expect(getHandModelErrorMessage(new Error('Failed to create WebGL context'))).toContain(
      'WebGL support',
    )
  })

  it('returns a clear fallback message for unknown errors', () => {
    expect(getHandModelErrorMessage('unexpected failure')).toContain(
      'Could not initialize the hand-tracking model',
    )
  })
})