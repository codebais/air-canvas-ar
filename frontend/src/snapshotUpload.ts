import type { CapturedSnapshot, SnapshotCaptureMode } from './snapshotCapture'

export const DEFAULT_BACKEND_BASE_URL = 'http://127.0.0.1:8000'
export const MAX_SNAPSHOT_UPLOAD_BYTES = 5 * 1024 * 1024
export const MAX_SNAPSHOT_TITLE_LENGTH = 120

export interface UploadedSnapshotResource {
  id: string
  share_url: string
  image_url: string
  mime_type: 'image/png' | 'image/jpeg'
  byte_size: number
  width: number
  height: number
  capture_mode: SnapshotCaptureMode
  title: string | null
  stroke_count: number
  physics_body_count: number
  created_at: string
}

export interface SnapshotUploadSuccess {
  snapshot: UploadedSnapshotResource
  shareToken: string
  requestId: string | null
}

export interface SnapshotUploadRequest {
  snapshot: CapturedSnapshot
  hasExplicitConsent: boolean
  title?: string
  baseUrl?: string
  signal?: AbortSignal
  fetchFn?: typeof fetch
}

export class SnapshotUploadError extends Error {
  readonly code: string
  readonly statusCode: number | null
  readonly requestId: string | null

  constructor(
    message: string,
    code: string,
    statusCode: number | null = null,
    requestId: string | null = null,
  ) {
    super(message)
    this.name = 'SnapshotUploadError'
    this.code = code
    this.statusCode = statusCode
    this.requestId = requestId
  }
}

export function resolveBackendBaseUrl(customBaseUrl?: string): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined

  const candidate = (customBaseUrl ?? envUrl ?? DEFAULT_BACKEND_BASE_URL).trim()
  const base = candidate.length > 0 ? candidate : DEFAULT_BACKEND_BASE_URL
  return base.replace(/\/+$/, '')
}

export function normalizeSnapshotTitle(rawTitle: string | undefined): string | null {
  if (!rawTitle) {
    return null
  }
  const trimmed = rawTitle.trim()
  if (!trimmed) {
    return null
  }
  return trimmed.slice(0, MAX_SNAPSHOT_TITLE_LENGTH)
}

export function validateUploadConsentAndSize(
  snapshot: CapturedSnapshot,
  hasExplicitConsent: boolean,
): void {
  if (!hasExplicitConsent) {
    throw new SnapshotUploadError(
      'Upload blocked: confirm consent first before sending this snapshot.',
      'upload_consent_required',
    )
  }

  if (snapshot.byteSize <= 0 || snapshot.blob.size <= 0) {
    throw new SnapshotUploadError(
      'Cannot upload an empty snapshot image.',
      'empty_snapshot_blob',
    )
  }

  if (
    snapshot.byteSize > MAX_SNAPSHOT_UPLOAD_BYTES ||
    snapshot.blob.size > MAX_SNAPSHOT_UPLOAD_BYTES
  ) {
    throw new SnapshotUploadError(
      'Snapshot exceeds the 5 MB upload limit. Save locally or reduce canvas scale.',
      'snapshot_too_large',
    )
  }
}

export function buildSnapshotFormData(
  snapshot: CapturedSnapshot,
  title?: string,
): FormData {
  const formData = new FormData()
  formData.append('file', snapshot.blob, `air-canvas-${snapshot.captureMode}.png`)
  formData.append('capture_mode', snapshot.captureMode)
  formData.append('width', String(snapshot.width))
  formData.append('height', String(snapshot.height))
  formData.append('stroke_count', String(snapshot.strokeCount))
  formData.append('physics_body_count', String(snapshot.physicsBodyCount))

  const normalizedTitle = normalizeSnapshotTitle(title)
  if (normalizedTitle !== null) {
    formData.append('title', normalizedTitle)
  }

  return formData
}

interface ParsedBackendErrorBody {
  error?: {
    code?: unknown
    message?: unknown
    request_id?: unknown
  }
}

/**
 * Transmits a single user-confirmed snapshot to POST /api/v1/snapshots.
 * Never runs without explicit consent (`hasExplicitConsent === true`).
 */
export async function uploadSnapshotWithConsent(
  request: SnapshotUploadRequest,
): Promise<SnapshotUploadSuccess> {
  validateUploadConsentAndSize(request.snapshot, request.hasExplicitConsent)

  const fetchImpl = request.fetchFn ?? fetch
  const endpoint = `${resolveBackendBaseUrl(request.baseUrl)}/api/v1/snapshots`
  const formData = buildSnapshotFormData(request.snapshot, request.title)

  let response: Response
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      body: formData,
      signal: request.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new SnapshotUploadError(
        'Snapshot upload cancelled.',
        'upload_cancelled',
      )
    }
    throw new SnapshotUploadError(
      'Could not reach snapshot server. Your local preview is still safe to save.',
      'network_unreachable',
    )
  }

  const headerRequestId = response.headers?.get?.('X-Request-ID') ?? null

  if (!response.ok) {
    let errorCode = `http_${response.status}`
    let errorMessage = `Upload failed with status ${response.status}.`
    let responseRequestId = headerRequestId

    try {
      const body = (await response.json()) as ParsedBackendErrorBody
      if (body.error) {
        if (typeof body.error.code === 'string' && body.error.code) {
          errorCode = body.error.code
        }
        if (typeof body.error.message === 'string' && body.error.message) {
          errorMessage = body.error.message
        }
        if (typeof body.error.request_id === 'string' && body.error.request_id) {
          responseRequestId = body.error.request_id
        }
      }
    } catch {
      // Keep status fallback error message when response body is not JSON.
    }

    throw new SnapshotUploadError(
      errorMessage,
      errorCode,
      response.status,
      responseRequestId,
    )
  }

  const payload = (await response.json()) as {
    snapshot: UploadedSnapshotResource
    share_token: string
  }

  return {
    snapshot: payload.snapshot,
    shareToken: payload.share_token,
    requestId: headerRequestId,
  }
}
