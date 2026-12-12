import { getCanvasBackingSize, type Size2D } from './videoGeometry'

export function prepareCanvas2D(
  canvas: HTMLCanvasElement,
  stageSize: Size2D,
  rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1,
): CanvasRenderingContext2D | null {
  const backing = getCanvasBackingSize(stageSize, rawDpr)
  if (!backing) return null

  if (canvas.width !== backing.width || canvas.height !== backing.height) {
    canvas.width = backing.width
    canvas.height = backing.height
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.setTransform(backing.dpr, 0, 0, backing.dpr, 0, 0)
  ctx.clearRect(0, 0, stageSize.width, stageSize.height)
  return ctx
}
