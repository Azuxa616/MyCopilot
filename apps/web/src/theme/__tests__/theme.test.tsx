import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  THEME_STORAGE_KEY,
  resetThemeStoreForTests,
  setThemeMode,
  useTheme,
} from '../index'
import { ThemeToggle } from '../../components/common/ThemeToggle'

interface MockMatchMediaController {
  setMatches: (next: boolean) => void
}

function installMatchMediaMock(initialMatches: boolean): MockMatchMediaController {
  let matches = initialMatches
  const changeListeners = new Set<(event: MediaQueryListEvent) => void>()

  const mql = {
    get matches() {
      return matches
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
      if (type === 'change') changeListeners.add(cb)
    }),
    removeEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
      if (type === 'change') changeListeners.delete(cb)
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }

  vi.stubGlobal('matchMedia', vi.fn(() => mql))

  return {
    setMatches(next: boolean) {
      matches = next
      const event = { matches: next, media: mql.media } as MediaQueryListEvent
      changeListeners.forEach((cb) => cb(event))
    },
  }
}

function ThemeProbe({ id }: { id: string }) {
  const { mode, resolvedTheme, setMode } = useTheme()
  return (
    <div data-testid={id}>
      <span data-testid={`${id}-mode`}>{mode}</span>
      <span data-testid={`${id}-resolved`}>{resolvedTheme}</span>
      <button type="button" onClick={() => setMode('dark')}>
        set-dark-{id}
      </button>
    </div>
  )
}

describe('theme infrastructure & ThemeToggle', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.style.colorScheme = ''
    resetThemeStoreForTests()
  })

  afterEach(() => {
    cleanup()
    resetThemeStoreForTests()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('defaults to system mode and follows prefers-color-scheme changes in real time', () => {
    const media = installMatchMediaMock(false)

    render(<ThemeProbe id="p1" />)

    expect(screen.getByTestId('p1-mode').textContent).toBe('system')
    expect(screen.getByTestId('p1-resolved').textContent).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.style.colorScheme).toBe('light')

    act(() => {
      media.setMatches(true)
    })

    expect(screen.getByTestId('p1-resolved').textContent).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('persists selected mode to localStorage and ignores media changes when locked to explicit mode', () => {
    const media = installMatchMediaMock(false)

    render(<ThemeProbe id="p1" />)

    act(() => {
      setThemeMode('dark')
    })

    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(screen.getByTestId('p1-mode').textContent).toBe('dark')
    expect(screen.getByTestId('p1-resolved').textContent).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')

    act(() => {
      media.setMatches(false)
    })
    expect(screen.getByTestId('p1-resolved').textContent).toBe('dark')
  })

  it('synchronizes state across multiple components without requiring a provider', () => {
    installMatchMediaMock(false)

    render(
      <div>
        <ThemeProbe id="first" />
        <ThemeProbe id="second" />
      </div>,
    )

    fireEvent.click(screen.getByText('set-dark-first'))

    expect(screen.getByTestId('first-mode').textContent).toBe('dark')
    expect(screen.getByTestId('second-mode').textContent).toBe('dark')
    expect(screen.getByTestId('second-resolved').textContent).toBe('dark')
  })

  it('degrades gracefully when localStorage throws', () => {
    installMatchMediaMock(true)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })

    render(<ThemeProbe id="safe" />)
    expect(screen.getByTestId('safe-mode').textContent).toBe('system')
    expect(screen.getByTestId('safe-resolved').textContent).toBe('dark')

    act(() => {
      setThemeMode('light')
    })
    expect(screen.getByTestId('safe-mode').textContent).toBe('light')
    expect(screen.getByTestId('safe-resolved').textContent).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('ThemeToggle renders radiogroup with aria-checked and supports click & keyboard navigation', () => {
    installMatchMediaMock(false)

    render(<ThemeToggle />)

    const group = screen.getByRole('radiogroup', { name: '主题模式' })
    expect(group).toBeTruthy()

    const lightBtn = screen.getByRole('radio', { name: '浅色' })
    const darkBtn = screen.getByRole('radio', { name: '深色' })
    const systemBtn = screen.getByRole('radio', { name: '跟随系统' })

    expect(systemBtn.getAttribute('aria-checked')).toBe('true')
    expect(lightBtn.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(darkBtn)
    expect(darkBtn.getAttribute('aria-checked')).toBe('true')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')

    // ArrowRight wraps from dark (index 1) -> system (index 2)
    fireEvent.keyDown(darkBtn, { key: 'ArrowRight' })
    expect(systemBtn.getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(systemBtn)

    // Home jumps to light (index 0)
    fireEvent.keyDown(systemBtn, { key: 'Home' })
    expect(lightBtn.getAttribute('aria-checked')).toBe('true')
    expect(document.documentElement.dataset.theme).toBe('light')

    // ArrowLeft wraps from light (index 0) -> system (index 2)
    fireEvent.keyDown(lightBtn, { key: 'ArrowLeft' })
    expect(systemBtn.getAttribute('aria-checked')).toBe('true')
  })
})
