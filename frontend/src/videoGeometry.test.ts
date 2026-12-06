import { describe, expect, it } from 'vitest'
import {
  getCanvasBackingSize,
  getContainedVideoRect,
  mapNormalizedPointToStage,
  type Size2D,
} from './videoGeometry'

const VIDEO_16_9: Size2D = { width: 1280, height: 720 }

describe('getContainedVideoRect', () => {
  it('adds top and bottom letterbox offsets for a 16:9 video in a 4:3 stage', () => {
    const stage4x3: Size2D = { width: 800, height: 600 }

    expect(getContainedVideoRect(VIDEO_16_9, stage4x3)).toEqual({
      x: 0,
      y: 75,
      width: 800,
      height: 450,
    })
  })

  it('adds left and right pillarbox offsets for a 16:9 video in a wide stage', () => {
    const wideStage: Size2D = { width: 1280, height: 360 }

    expect(getContainedVideoRect(VIDEO_16_9, wideStage)).toEqual({
      x: 320,
      y: 0,
      width: 640,
      height: 360,
    })
  })

  it('returns null when video or stage size is zero or negative', () => {
    expect(getContainedVideoRect({ width: 0, height: 720 }, { width: 800, height: 600 })).toBeNull()
    expect(getContainedVideoRect(VIDEO_16_9, { width: 800, height: -10 })).toBeNull()
  })

})

describe('mapNormalizedPointToStage', () => {
  it('maps corners with letterbox offsets and default selfie mirroring', () => {
    const stage4x3: Size2D = { width: 800, height: 600 }

    expect(mapNormalizedPointToStage({ x: 0, y: 0 }, VIDEO_16_9, stage4x3)).toEqual({
      x: 800,
      y: 75,
    })
    expect(mapNormalizedPointToStage({ x: 1, y: 0 }, VIDEO_16_9, stage4x3)).toEqual({
      x: 0,
      y: 75,
    })
    expect(mapNormalizedPointToStage({ x: 0, y: 1 }, VIDEO_16_9, stage4x3)).toEqual({
      x: 800,
      y: 525,
    })
    expect(mapNormalizedPointToStage({ x: 1, y: 1 }, VIDEO_16_9, stage4x3)).toEqual({
      x: 0,
      y: 525,
    })
  
  })

  it('flips left and right correctly on a mid-frame point', () => {
    const stage4x3: Size2D = { width: 800, height: 600 }

    expect(mapNormalizedPointToStage({ x: 0.25, y: 0.5 }, VIDEO_16_9, stage4x3)).toEqual({
      x: 600,
      y: 300,
    })
    expect(
      mapNormalizedPointToStage({ x: 0.25, y: 0.5 }, VIDEO_16_9, stage4x3, { mirrored: false }),
    ).toEqual({
      x: 200,
      y: 300,
    })
  
    
  })

  it('applies left/right pillarbox offset when stage is wider than 16:9', () => {
    const wideStage: Size2D = { width: 1280, height: 360 }

    expect(mapNormalizedPointToStage({ x: 0, y: 0 }, VIDEO_16_9, wideStage)).toEqual({
      x: 960,
      y: 0,
    })
    expect(mapNormalizedPointToStage({ x: 1, y: 1 }, VIDEO_16_9, wideStage)).toEqual({
      x: 320,
      y: 360,
    })
  })

  it('returns null for invalid point coordinates or dimensions', () => {
    const stage4x3: Size2D = { width: 800, height: 600 }

    expect(mapNormalizedPointToStage({ x: Number.NaN, y: 0.5 }, VIDEO_16_9, stage4x3)).toBeNull()
    expect(mapNormalizedPointToStage({ x: 0.5, y: 0.5 }, { width: 0, height: 0 }, stage4x3)).toBeNull()
  })

   it('keeps 16:9 aspect ratio and centered midpoint across stage resizes', () => {
    const resizedStages: Size2D[] = [
      { width: 960, height: 540 },
      { width: 400, height: 400 },
      { width: 360, height: 640 },
    ]

    for (const stage of resizedStages) {
      const rect = getContainedVideoRect(VIDEO_16_9, stage)
      expect(rect).not.toBeNull()
      if (!rect) continue

      expect(rect.width / rect.height).toBeCloseTo(16 / 9)
      expect(mapNormalizedPointToStage({ x: 0.5, y: 0.5 }, VIDEO_16_9, stage)).toEqual({
        x: stage.width / 2,
        y: stage.height / 2,
      })
    }
  })

  it('keeps mirrored and unmirrored points symmetric across the stage center', () => {
    const stage: Size2D = { width: 960, height: 540 }

    const mirrored = mapNormalizedPointToStage({ x: 0.2, y: 0.4 }, VIDEO_16_9, stage)
    const unmirrored = mapNormalizedPointToStage({ x: 0.2, y: 0.4 }, VIDEO_16_9, stage, {
      mirrored: false,
    })

    expect(mirrored).not.toBeNull()
    expect(unmirrored).not.toBeNull()
    if (!mirrored || !unmirrored) return

    expect(mirrored.x).toBeCloseTo(768)
    expect(unmirrored.x).toBeCloseTo(192)
    expect(mirrored.x + unmirrored.x).toBeCloseTo(stage.width)
    expect(mirrored.y).toBeCloseTo(unmirrored.y)
  })

  it('maps a 4:3 webcam inside our 16:9 stage with pillarbox offsets', () => {
    const video4x3: Size2D = { width: 640, height: 480 }
    const stage16x9: Size2D = { width: 960, height: 540 }

    expect(mapNormalizedPointToStage({ x: 0, y: 0 }, video4x3, stage16x9)).toEqual({
      x: 840,
      y: 0,
    })
    expect(mapNormalizedPointToStage({ x: 1, y: 1 }, video4x3, stage16x9)).toEqual({
      x: 120,
      y: 540,
    })
  }) 

})

describe('getCanvasBackingSize', () => {
  it('scales CSS dimensions by devicePixelRatio and updates cleanly on resize', () => {
    expect(getCanvasBackingSize({ width: 800, height: 450 }, 2)).toEqual({
      width: 1600,
      height: 900,
      dpr: 2,
    })

    expect(getCanvasBackingSize({ width: 333, height: 187 }, 1.5)).toEqual({
      width: 500,
      height: 281,
      dpr: 1.5,
    })
  })

  it('falls back to dpr 1 when devicePixelRatio is invalid', () => {
    expect(getCanvasBackingSize({ width: 640, height: 360 }, 0)).toEqual({
      width: 640,
      height: 360,
      dpr: 1,
    })
    expect(getCanvasBackingSize({ width: 640, height: 360 }, Number.NaN)).toEqual({
      width: 640,
      height: 360,
      dpr: 1,
    })
  })

  it('returns null when stage CSS dimensions are zero or negative', () => {
    expect(getCanvasBackingSize({ width: 0, height: 450 }, 2)).toBeNull()
    expect(getCanvasBackingSize({ width: 800, height: -10 }, 2)).toBeNull()
  })
})