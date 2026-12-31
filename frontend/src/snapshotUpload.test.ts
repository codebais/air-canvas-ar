import { describe, expect, it, vi } from 'vitest'
import type { CapturedSnapshot } from './snapshotCapture'
import {
  MAX_SNAPSHOT_UPLOAD_BYTES,
  SnapshotUploadError,
  buildSnapshotFormData,
  normalizeSnapshotTitle,
  uploadSnapshotWithConsent,
} from './snapshotUpload'

function makeCapturedSnapshot(
  overrides: Partial<CapturedSnapshot> = {},
): CapturedSnapshot {
  const blob =
    overrides.blob ?? new Blob(['fake-png-content'], { type: 'image/png' })
  return {
    blob,
    objectUrl: 'blob:http://localhost/snapshot-1',
    mimeType: 'image/png',
    width: 960,
    height: 540,
    byteSize: overrides.byteSize ?? blob.size,
    captureMode: 'composite',
    strokeCount: 3,
    physicsBodyCount: 2,
    capturedAtIso: '2026-12-31T12:00:00.000Z',
    ...overrides,
  }
}

describe('snapshot upload consent and request safety', () => {
  it('blocks upload and never calls fetch when explicit user consent is false', async () => {
    const fetchSpy = vi.fn()
    const snapshot = makeCapturedSnapshot()

    await expect(
      uploadSnapshotWithConsent({
        snapshot,
        hasExplicitConsent: false,
        title: 'Should never send',
        fetchFn: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/confirm consent first/i)

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects oversized blobs (> 5 MB) before transmitting over network', async () => {
    const fetchSpy = vi.fn()
    const snapshot = makeCapturedSnapshot({
      byteSize: MAX_SNAPSHOT_UPLOAD_BYTES + 1,
    })

    await expect(
      uploadSnapshotWithConsent({
        snapshot,
        hasExplicitConsent: true,
        fetchFn: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/5 MB/i)

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('sends a single multipart POST with normalized metadata only after explicit consent', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          snapshot: {
            id: '11111111-1111-1111-1111-111111111111',
            share_url: '/api/v1/snapshots/share/tok',
            image_url: '/api/v1/snapshots/11111111-1111-1111-1111-111111111111/image',
            mime_type: 'image/png',
            byte_size: 16,
            width: 960,
            height: 540,
            capture_mode: 'artwork-only',
            title: 'My Drawing',
            stroke_count: 3,
            physics_body_count: 2,
            created_at: '2026-12-31T12:00:00Z',
          },
          share_token: 'tok-abcdef1234567890',
        }),
        {
          status: 201,
          headers: { 'X-Request-ID': 'req-upload-1' },
        },
      ),
    )

    const snapshot = makeCapturedSnapshot({ captureMode: 'artwork-only' })
    const result = await uploadSnapshotWithConsent({
      snapshot,
      hasExplicitConsent: true,
      title: '   My Drawing   ',
      baseUrl: 'http://127.0.0.1:8000/',
      fetchFn: fetchSpy as unknown as typeof fetch,
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:8000/api/v1/snapshots')
    expect(init.method).toBe('POST')
    expect(init.body).toBeInstanceOf(FormData)

    const sentForm = init.body as FormData
    expect(sentForm.get('capture_mode')).toBe('artwork-only')
    expect(sentForm.get('width')).toBe('960')
    expect(sentForm.get('height')).toBe('540')
    expect(sentForm.get('title')).toBe('My Drawing')

    expect(result.requestId).toBe('req-upload-1')
    expect(result.shareToken).toBe('tok-abcdef1234567890')
    expect(result.snapshot.id).toBe('11111111-1111-1111-1111-111111111111')
  })

  it('surfaces backend structured error code and request_id without losing state', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'snapshot_storage_not_implemented',
            message: 'Snapshot persistence will be implemented after backend contract setup.',
            request_id: 'req-501-abc',
          },
        }),
        { status: 501, headers: { 'X-Request-ID': 'req-501-abc' } },
      ),
    )

    let caught: unknown = null
    try {
      await uploadSnapshotWithConsent({
        snapshot: makeCapturedSnapshot(),
        hasExplicitConsent: true,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(SnapshotUploadError)
    const uploadErr = caught as SnapshotUploadError
    expect(uploadErr.statusCode).toBe(501)
    expect(uploadErr.code).toBe('snapshot_storage_not_implemented')
    expect(uploadErr.requestId).toBe('req-501-abc')
  })

  it('normalizes title whitespace and builds clean form data fields', () => {
    expect(normalizeSnapshotTitle('   ')).toBeNull()
    expect(normalizeSnapshotTitle('a'.repeat(140))?.length).toBe(120)

    const form = buildSnapshotFormData(makeCapturedSnapshot(), '  ')
    expect(form.get('title')).toBeNull()
    expect(form.get('stroke_count')).toBe('3')
    expect(form.get('physics_body_count')).toBe('2')
  })
})
