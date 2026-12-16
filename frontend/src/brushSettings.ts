export interface BrushColorPreset {
  label: string
  value: string
}

export interface BrushSettings {
  color: string
  width: number
}

export const MIN_BRUSH_WIDTH = 2
export const MAX_BRUSH_WIDTH = 36
export const DEFAULT_BRUSH_WIDTH = 10
export const DEFAULT_BRUSH_COLOR = '#14b8a6'

export const BRUSH_COLOR_PRESETS: readonly BrushColorPreset[] = [
  { label: 'Teal', value: '#14b8a6' },
  { label: 'Orange', value: '#f97316' },
  { label: 'Blue', value: '#3b82f6' },
  { label: 'Pink', value: '#ec4899' },
  { label: 'Yellow', value: '#facc15' },
  { label: 'Ink', value: '#1f2937' },
]

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i

export function normalizeBrushColor(color: string): string {
  const trimmed = color.trim()
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return DEFAULT_BRUSH_COLOR
  }

  return trimmed.toLowerCase()
}

export function clampBrushWidth(width: number): number {
  if (!Number.isFinite(width) || width <= 0) {
    return DEFAULT_BRUSH_WIDTH
  }

  return Math.min(
    MAX_BRUSH_WIDTH,
    Math.max(MIN_BRUSH_WIDTH, Math.round(width)),
  )
}

export function getBrushColorLabel(color: string): string {
  const normalized = normalizeBrushColor(color)
  const preset = BRUSH_COLOR_PRESETS.find((item) => item.value === normalized)
  return preset ? preset.label : normalized
}

export function freezeBrushStyle(settings: Partial<BrushSettings>): BrushSettings {
  return {
    color: normalizeBrushColor(settings.color ?? DEFAULT_BRUSH_COLOR),
    width: clampBrushWidth(settings.width ?? DEFAULT_BRUSH_WIDTH),
  }
}
