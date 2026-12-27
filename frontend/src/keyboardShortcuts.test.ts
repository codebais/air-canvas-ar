import { describe, expect, it } from 'vitest'
import { resolveStudioShortcut } from './keyboardShortcuts'

describe('resolveStudioShortcut', () => {
  it('maps keyboard shortcuts for camera, pause, reset, test ball drop, and undo', () => {
    expect(resolveStudioShortcut({ key: 'k' })).toBe('toggle-camera')
    expect(resolveStudioShortcut({ key: 'K' })).toBe('toggle-camera')
    expect(resolveStudioShortcut({ key: 'p' })).toBe('toggle-pause')
    expect(resolveStudioShortcut({ key: 'r' })).toBe('reset-simulation')
    expect(resolveStudioShortcut({ key: 'b' })).toBe('drop-ball')
    expect(resolveStudioShortcut({ key: 'u' })).toBe('undo-stroke')
    expect(resolveStudioShortcut({ key: 'z', ctrlKey: true })).toBe('undo-stroke')
    expect(resolveStudioShortcut({ key: 'z', metaKey: true })).toBe('undo-stroke')
    // Keep browser reload shortcuts (Cmd+R / Ctrl+R) untouched
    expect(resolveStudioShortcut({ key: 'r', metaKey: true })).toBeNull()
    expect(resolveStudioShortcut({ key: 'r', ctrlKey: true })).toBeNull()
  })

  it('ignores events coming from form controls, contentEditable, or unrelated modifier keys', () => {
    expect(
      resolveStudioShortcut({ key: 'b', targetTagName: 'INPUT' }),
    ).toBeNull()
    expect(
      resolveStudioShortcut({ key: 'u', targetTagName: 'SELECT' }),
    ).toBeNull()
    expect(
      resolveStudioShortcut({ key: 'k', targetTagName: 'TEXTAREA' }),
    ).toBeNull()
    expect(
      resolveStudioShortcut({ key: 'u', isContentEditable: true }),
    ).toBeNull()
    expect(resolveStudioShortcut({ key: 'u', altKey: true })).toBeNull()
    expect(
      resolveStudioShortcut({ key: 'z', ctrlKey: true, shiftKey: true }),
    ).toBeNull()
  })
})
