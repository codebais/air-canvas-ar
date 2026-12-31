import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ARTWORK_BACKDROP,
  DEFAULT_COMPOSITE_BACKDROP,
  canvasToBlobSafe,
  composeSnapshotToContext,
  formatSnapshotBytes,
} from './snapshotCapture'

function createMockContextRecorder() {
  const ops: string[] = []
  const fillStyles: string[] = []

  const ctx = {
    set fillStyle(value: string) {
      fillStyles.push(value)
    },
    get fillStyle() {
      return fillStyles[fillStyles.length - 1] ?? ''
    },
    fillRect: (x: number, y: number, w: number, h: number) =>
      ops.push(`fillRect:${x},${y},${w},${h}`),
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    translate: (x: number, y: number) => ops.push(`translate:${x},${y}`),
    scale: (sx: number, sy: number) => ops.push(`scale:${sx},${sy}`),
    rotate: (a: number) => ops.push(`rotate:${a.toFixed(2)}`),
    beginPath: () => ops.push('beginPath'),
    moveTo: (x: number, y: number) => ops.push(`moveTo:${x},${y}`),
    lineTo: (x: number, y: number) => ops.push(`lineTo:${x},${y}`),
    arc: (x: number, y: number, r: number) => ops.push(`arc:${x},${y},${r}`),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    drawImage: (source: unknown, x: number, y: number, w: number, h: number) => {
      const tag = (source as { tag?: string }).tag ?? 'unknown'
      ops.push(`drawImage:${tag}:${x},${y},${w},${h}`)
    },
  }

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    ops,
    fillStyles,
  }
}

describe('snapshotCapture composition and blob safety', () => {
  it('composites mirrored video using exact letterbox fit plus unmirrored artwork and overlay', () => {
    const recorder = createMockContextRecorder()
    // 4:3 video (640x480) inside 16:9 stage (960x540) -> rect { x: 120, y: 0, width: 720, height: 540 }
    const fakeVideo = {
      tag: 'video',
      readyState: 4,
      videoWidth: 640,
      videoHeight: 480,
    } as unknown as HTMLVideoElement
    const fakeArtwork = {
      tag: 'artwork',
      width: 960,
      height: 540,
    } as unknown as HTMLCanvasElement
    const fakeOverlay = {
      tag: 'overlay',
      width: 960,
      height: 540,
    } as unknown as HTMLCanvasElement

    const ok = composeSnapshotToContext(recorder.ctx, {
      stageSize: { width: 960, height: 540 },
      captureMode: 'composite',
      video: fakeVideo,
      artworkCanvas: fakeArtwork,
      overlayCanvas: fakeOverlay,
    })

    expect(ok).toBe(true)
    expect(recorder.fillStyles[0]).toBe(DEFAULT_COMPOSITE_BACKDROP)
    expect(recorder.ops).toEqual([
      'fillRect:0,0,960,540',
      'save',
      // Right edge = x (120) + width (720) = 840, then scale(-1, 1) mirrors ONLY the video
      'translate:840,0',
      'scale:-1,1',
      'drawImage:video:0,0,720,540',
      'restore',
      // Artwork and overlay draw unmirrored across the full stage (matching live alignment)
      'drawImage:artwork:0,0,960,540',
      'drawImage:overlay:0,0,960,540',
    ])
  })

  it('omits camera video and debug overlay in artwork-only mode, drawing only cream backdrop, strokes, and physics bodies', () => {
    const recorder = createMockContextRecorder()
    const fakeVideo = {
      tag: 'video',
      readyState: 4,
      videoWidth: 640,
      videoHeight: 480,
    } as unknown as HTMLVideoElement
    const fakeArtwork = {
      tag: 'artwork',
      width: 800,
      height: 450,
    } as unknown as HTMLCanvasElement
    const fakeOverlay = {
      tag: 'overlay',
      width: 800,
      height: 450,
    } as unknown as HTMLCanvasElement

    const ok = composeSnapshotToContext(recorder.ctx, {
      stageSize: { width: 800, height: 450 },
      captureMode: 'artwork-only',
      video: fakeVideo,
      artworkCanvas: fakeArtwork,
      overlayCanvas: fakeOverlay,
      physicsBodies: [
        {
          id: 1,
          label: 'stage-ball',
          kind: 'circle',
          x: 400,
          y: 220,
          angle: 0,
          radius: 20,
          fillColor: '#f97316',
          strokeColor: '#ffffff',
          isStatic: false,
        },
      ],
    })

    expect(ok).toBe(true)
    expect(recorder.fillStyles[0]).toBe(DEFAULT_ARTWORK_BACKDROP)
    expect(recorder.ops.some((op) => op.includes('drawImage:video'))).toBe(false)
    expect(recorder.ops.some((op) => op.includes('drawImage:overlay'))).toBe(false)
    expect(recorder.ops).toContain('drawImage:artwork:0,0,800,450')
    expect(recorder.ops).toContain('arc:0,0,20')
  })

  it('returns false on zero/invalid stage dimensions without throwing', () => {
    const recorder = createMockContextRecorder()
    expect(
      composeSnapshotToContext(recorder.ctx, {
        stageSize: { width: 0, height: 540 },
        captureMode: 'composite',
      }),
    ).toBe(false)
  })

  it('exports blobs safely and converts CORS taint SecurityError or null blobs into readable errors', async () => {
    const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' })
    const okCanvas = {
      toBlob: (cb: BlobCallback) => cb(fakeBlob),
    } as unknown as HTMLCanvasElement
    await expect(canvasToBlobSafe(okCanvas)).resolves.toBe(fakeBlob)

    const taintedCanvas = {
      toBlob: () => {
        const err = new Error('Tainted canvases may not be exported.')
        err.name = 'SecurityError'
        throw err
      },
    } as unknown as HTMLCanvasElement
    await expect(canvasToBlobSafe(taintedCanvas)).rejects.toThrow(
      /cross-origin media tainted/i,
    )

    const nullBlobCanvas = {
      toBlob: (cb: BlobCallback) => cb(null),
    } as unknown as HTMLCanvasElement
    await expect(canvasToBlobSafe(nullBlobCanvas)).rejects.toThrow(
      /did not produce an image blob/i,
    )
  })

  it('formats byte sizes cleanly for preview telemetry', () => {
    expect(formatSnapshotBytes(512)).toBe('512 B')
    expect(formatSnapshotBytes(1536)).toBe('1.5 KB')
    expect(formatSnapshotBytes(2 * 1024 * 1024)).toBe('2.00 MB')
  })
})
