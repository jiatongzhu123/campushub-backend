import { vi } from 'vitest'
import type { Mock } from 'vitest'
import type { AuthSession, Reservation, Resource } from '../../src/types/api'

export const room: Resource = {
  id: '000000000000000000000001',
  name: 'Study Room',
  type: 'ROOM',
  location: 'Library',
  isAvailable: true,
}

export const printer: Resource = {
  id: '000000000000000000000002',
  name: '3D Printer',
  type: 'EQUIPMENT',
  location: 'Maker Lab',
  isAvailable: false,
}

export const session: AuthSession = {
  userId: 'student@example.edu',
  accessToken: 'test-access-token',
  expiresIn: 900,
}

export const reservation: Reservation = {
  id: '000000000000000000000101',
  resourceId: room.id,
  userId: session.userId,
  startTime: '2026-12-15T18:00:00.000Z',
  endTime: '2026-12-15T19:00:00.000Z',
  status: 'PENDING',
}

export function mockFetch(handler: (request: Request) => Response | Promise<Response>): Mock<typeof fetch> {
  const fetchMock = vi.fn<typeof fetch>(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input : new URL(input, 'http://localhost')
    return handler(new Request(url, init))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

export function deferred<T>(): Deferred<T> {
  return Promise.withResolvers<T>()
}
