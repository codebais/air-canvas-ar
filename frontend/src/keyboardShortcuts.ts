export type StudioShortcutAction =
  | 'toggle-camera'
  | 'drop-ball'
  | 'undo-stroke'
  | 'toggle-pause'
  | 'reset-simulation'

export interface KeyboardShortcutInput {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  targetTagName?: string | null
  isContentEditable?: boolean
}

const INTERACTIVE_TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/**
 * Maps non-conflicting keyboard shortcuts to studio actions while ignoring
 * typing inside form inputs or editable controls.
 */
export function resolveStudioShortcut(
  input: KeyboardShortcutInput,
): StudioShortcutAction | null {
  if (input.isContentEditable) {
    return null
  }

  const tag = input.targetTagName?.toUpperCase()
  if (tag && INTERACTIVE_TEXT_TAGS.has(tag)) {
    return null
  }

  if (input.altKey) {
    return null
  }

  const normalizedKey = input.key.toLowerCase()
  const hasPrimaryModifier = Boolean(input.ctrlKey || input.metaKey)

  if (hasPrimaryModifier) {
    if (normalizedKey === 'z' && !input.shiftKey) {
      return 'undo-stroke'
    }
    return null
  }

  if (input.shiftKey) {
    return null
  }

  if (normalizedKey === 'u') {
    return 'undo-stroke'
  }
  if (normalizedKey === 'p') {
    return 'toggle-pause'
  }
  if (normalizedKey === 'r') {
    return 'reset-simulation'
  }
  if (normalizedKey === 'b') {
    return 'drop-ball'
  }
  if (normalizedKey === 'k') {
    return 'toggle-camera'
  }

  return null
}
