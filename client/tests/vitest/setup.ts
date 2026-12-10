import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach((): void => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
