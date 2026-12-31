import { prepareCanvas2D } from './canvas2d'
import {
  renderPhysicsBodies,
  type PhysicsBodyRenderSnapshot,
} from './stagePhysics'
import { getContainedVideoRect, type Size2D } from './videoGeometry'

export type SnapshotCaptureMode = 'composite' | 'artwork-only'

export const DEFAULT_COMPOSITE_BACKDROP = '#20242c'
export const DEFAULT_ARTWORK_BACKDROP = '#F7F6F1'
export const MAX_SNAPSHOT_PIXEL_RATIO = 2

export interface SnapshotComposeOptions {
  stageSize: Size2D
  captureMode: SnapshotCaptureMode
  video?: HTMLVideoElement | null
  videoDimensions?: Size2D | null
  artworkCanvas?: HTMLCanvasElement | null
  overlayCanvas?: HTMLCanvasElement | null
  physicsBodies?: readonly PhysicsBodyRenderSnapshot[]
  compositeBackdropColor?: string
  artworkBackdropColor?: string
}

export interface CaptureStageSnapshotOptions extends SnapshotComposeOptions {
  strokeCount?: number
  physicsBodyCount?: number
  rawDpr?: number
}

export interface CapturedSnapshot {
  blob: Blob
  objectUrl: string
  mimeType: 'image/png'
  width: number
  height: number
  byteSize: number
  captureMode: SnapshotCaptureMode
  strokeCount: number
  physicsBodyCount: number
  capturedAtIso: string
}

function hasDrawableCanvas(
  canvas: HTMLCanvasElement | null | undefined,
): canvas is HTMLCanvasElement {
  return (
    canvas !== null &&
    canvas !== undefined &&
    Number.isFinite(canvas.width) &&
    Number.isFinite(canvas.height) &&
    canvas.width > 0 &&
    canvas.height > 0
  )
}

function resolveVideoSourceSize(
  video: HTMLVideoElement | null | undefined,
  fallbackDimensions: Size2D | null | undefined,
): Size2D | null {
  if (!video) {
    return null
  }

  // HAVE_CURRENT_DATA (2) or higher means a decoded frame is available for drawImage.
  if (typeof video.readyState === 'number' && video.readyState < 2) {
    return null
  }

  const width =
    video.videoWidth > 0 ? video.videoWidth : (fallbackDimensions?.width ?? 0)
  const height =
    video.videoHeight > 0 ? video.videoHeight : (fallbackDimensions?.height ?? 0)

  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null
  }

  return { width, height }
}

/**
 * Composites stage layers onto a prepared Canvas 2D context.
 * Mirrors ONLY the video layer in 'composite' mode using getContainedVideoRect,
 * matching the CSS object-fit: contain + scaleX(-1) stage preview.
 */
export function composeSnapshotToContext(
  ctx: CanvasRenderingContext2D,
  options: SnapshotComposeOptions,
): boolean {
  const {
    stageSize,
    captureMode,
    video = null,
    videoDimensions = null,
    artworkCanvas = null,
    overlayCanvas = null,
    physicsBodies = [],
    compositeBackdropColor = DEFAULT_COMPOSITE_BACKDROP,
    artworkBackdropColor = DEFAULT_ARTWORK_BACKDROP,
  } = options

  if (
    !Number.isFinite(stageSize.width) ||
    !Number.isFinite(stageSize.height) ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return false
  }

  if (captureMode === 'artwork-only') {
    ctx.fillStyle = artworkBackdropColor
    ctx.fillRect(0, 0, stageSize.width, stageSize.height)

    if (hasDrawableCanvas(artworkCanvas)) {
      ctx.drawImage(artworkCanvas, 0, 0, stageSize.width, stageSize.height)
    }

    if (physicsBodies.length > 0) {
      renderPhysicsBodies(ctx, physicsBodies)
    }

    return true
  }

  ctx.fillStyle = compositeBackdropColor
  ctx.fillRect(0, 0, stageSize.width, stageSize.height)

  const videoSize = resolveVideoSourceSize(video, videoDimensions)
  if (video && videoSize) {
    const videoRect = getContainedVideoRect(videoSize, stageSize)
    if (videoRect) {
      ctx.save()
      ctx.translate(videoRect.x + videoRect.width, videoRect.y)
      ctx.scale(-1, 1)
      ctx.drawImage(video, 0, 0, videoRect.width, videoRect.height)
      ctx.restore()
    }
  }

  if (hasDrawableCanvas(artworkCanvas)) {
    ctx.drawImage(artworkCanvas, 0, 0, stageSize.width, stageSize.height)
  }

  if (hasDrawableCanvas(overlayCanvas)) {
    ctx.drawImage(overlayCanvas, 0, 0, stageSize.width, stageSize.height)
  } else if (physicsBodies.length > 0) {
    renderPhysicsBodies(ctx, physicsBodies)
  }

  return true
}

function isSecurityTaintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }

  return (
    error.name === 'SecurityError' ||
    error.message.toLowerCase().includes('tainted')
  )
}

/**
 * Exports a canvas to a Blob via canvas.toBlob, turning CORS SecurityError or null
 * results into clear messages instead of raw DOM exceptions.
 */
export function canvasToBlobSafe(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' = 'image/png',
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(
            new Error(
              'Snapshot capture failed: browser did not produce an image blob.',
            ),
          )
          return
        }
        resolve(blob)
      }, mimeType)
    } catch (error) {
      if (isSecurityTaintError(error)) {
        reject(
          new Error(
            'Snapshot capture blocked: cross-origin media tainted the canvas without CORS headers.',
          ),
        )
        return
      }
      reject(error instanceof Error ? error : new Error('Snapshot capture failed.'))
    }
  })
}

export function formatSnapshotBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B'
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * Renders the current scene to an offscreen canvas and creates a local preview Blob + Object URL.
 */
export async function captureStageSnapshot(
  options: CaptureStageSnapshotOptions,
): Promise<CapturedSnapshot> {
  const rawDpr =
    options.rawDpr ??
    (typeof window !== 'undefined' ? window.devicePixelRatio : 1)
  const boundedDpr = Math.min(
    MAX_SNAPSHOT_PIXEL_RATIO,
    Math.max(1, Number.isFinite(rawDpr) ? rawDpr : 1),
  )

  const offscreenCanvas = document.createElement('canvas')
  const ctx = prepareCanvas2D(offscreenCanvas, options.stageSize, boundedDpr)
  if (!ctx || !composeSnapshotToContext(ctx, options)) {
    throw new Error('Cannot capture snapshot before stage size is ready.')
  }

  const blob = await canvasToBlobSafe(offscreenCanvas, 'image/png')
  const objectUrl = URL.createObjectURL(blob)

  return {
    blob,
    objectUrl,
    mimeType: 'image/png',
    width: offscreenCanvas.width,
    height: offscreenCanvas.height,
    byteSize: blob.size,
    captureMode: options.captureMode,
    strokeCount: options.strokeCount ?? 0,
    physicsBodyCount: options.physicsBodyCount ?? 0,
    capturedAtIso: new Date().toISOString(),
  }
}
