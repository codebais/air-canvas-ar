export type ModelStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface HandModelState {
  status: ModelStatus
  errorMessage: string | null
}

export type HandModelAction =
  | { type: 'LOAD_START' }
  | { type: 'LOAD_SUCCESS' }
  | { type: 'LOAD_FAILED'; message: string }

export const initialHandModelState: HandModelState = {
  status: 'idle',
  errorMessage: null,
}

function getRawErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  if (typeof error === 'string') {
    return error
  }

  return ''
}

export function getHandModelErrorMessage(
  error: unknown,
  modelLabel = 'hand-tracking',
): string {
  const raw = getRawErrorMessage(error).toLowerCase()

  if (
    raw.includes('404') ||
    raw.includes('not found') ||
    raw.includes('modelassetpath') ||
    raw.includes('.task') ||
    raw.includes('failed to fetch') ||
    raw.includes('networkerror') ||
    raw.includes('load failed')
  ) {
    return `Could not load the ${modelLabel} model or WASM files. Check the asset paths and internet connection, then retry.`
  }

  if (raw.includes('wasm') || raw.includes('webassembly')) {
    return 'Failed to start the MediaPipe WebAssembly runtime. Check that the WASM path matches package version 1.3.0, then retry.'
  }

  if (raw.includes('webgl') || raw.includes('gpu') || raw.includes('delegate')) {
    return `Could not start graphics acceleration for ${modelLabel}. Reload the page or check browser WebGL support.`
  }

  return `Could not initialize the ${modelLabel} model. Check your network and model asset paths, then retry.`
}

export function handModelReducer(
  state: HandModelState,
  action: HandModelAction,
): HandModelState {
  switch (action.type) {
    case 'LOAD_START':
      if (state.status === 'loading' || state.status === 'ready') {
        return state
      }
      return {
        status: 'loading',
        errorMessage: null,
      }

    case 'LOAD_SUCCESS':
      if (state.status !== 'loading') {
        return state
      }
      return {
        status: 'ready',
        errorMessage: null,
      }

    case 'LOAD_FAILED':
      if (state.status !== 'loading') {
        return state
      }
      return {
        status: 'error',
        errorMessage: action.message,
      }

    default:
      return state
  }
}