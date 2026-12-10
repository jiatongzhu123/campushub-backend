import { expect, test } from 'vitest'
import { fetchResources, fetchUserReservations } from '../../src/api/campushubApi'
import { validateBookingWindow } from '../../src/utils/bookingDateTime'
import { mockFetch, reservation, room, session } from './fixtures'

interface ResponseFailure {
  name: string
  status: number
  body: string
  message: string
}

const responseFailures: ResponseFailure[] = [
  { name: 'a successful response with non-JSON data', status: 200, body: '<html>', message: 'The CampusHub API returned an unexpected response (HTTP 200).' },
  { name: 'a non-JSON client error', status: 404, body: '<html>', message: 'The CampusHub API could not complete the request (HTTP 404).' },
  { name: 'a proxy failure', status: 502, body: '<html>', message: 'The CampusHub service is unavailable (HTTP 502). Please try again.' },
  { name: 'a null JSON error', status: 400, body: 'null', message: 'CampusHub API request failed (HTTP 400).' },
  { name: 'a JSON error missing its code', status: 400, body: '{"message":"details"}', message: 'CampusHub API request failed (HTTP 400).' },
  { name: 'a JSON error with an invalid code', status: 400, body: '{"code":1,"message":"details"}', message: 'CampusHub API request failed (HTTP 400).' },
  { name: 'a JSON error with an invalid message', status: 400, body: '{"code":"VALIDATION_ERROR","message":[]}', message: 'CampusHub API request failed (HTTP 400).' },
]

test.each(responseFailures)('keeps the status and reports guidance for $name', async ({ status, body, message }: ResponseFailure): Promise<void> => {
  mockFetch((): Response => new Response(body, { status }))
  await expect(fetchResources()).rejects.toMatchObject({ name: 'CampusHubApiError', status, message, code: undefined })
})

test('rejects an invalid pagination cursor without issuing another request', async (): Promise<void> => {
  const fetchMock = mockFetch((): Response => Response.json([room], { headers: { 'X-Next-Cursor': 'invalid' } }))
  await expect(fetchResources()).rejects.toMatchObject({
    status: 200,
    message: 'The CampusHub API returned an invalid list cursor.',
  })
  expect(fetchMock).toHaveBeenCalledOnce()
})

test('preserves bearer authorization and abort behavior across reservation pages and stops at a repeated cursor', async (): Promise<void> => {
  const controller = new AbortController()
  const after: Array<string | null> = []
  const signals: AbortSignal[] = []
  const fetchMock = mockFetch((request: Request): Response => {
    const url = new URL(request.url)
    expect(url.pathname).toBe('/api/v1/reservations/user/student%40example.edu')
    expect(url.searchParams.get('limit')).toBe('100')
    expect(request.method).toBe('GET')
    expect(request.headers.get('Authorization')).toBe('Bearer ' + session.accessToken)
    signals.push(request.signal)
    after.push(url.searchParams.get('after'))
    return Response.json([reservation], { headers: { 'X-Next-Cursor': reservation.id } })
  })
  await expect(fetchUserReservations(session.userId, session.accessToken, controller.signal)).rejects.toMatchObject({
    status: 200,
    message: 'The CampusHub API returned an invalid list cursor.',
  })
  expect(after).toEqual([null, reservation.id])
  expect(fetchMock).toHaveBeenCalledTimes(2)
  controller.abort()
  expect(signals.map((signal: AbortSignal): boolean => signal.aborted)).toEqual([true, true])
})

test.each([
  'not a date',
  '2026-13-15T10:00',
  '2026-02-30T10:00',
  '2026-12-15T24:00',
  '2026-12-15T10:60',
])('rejects an invalid local datetime (%s) in either field', (invalid: string): void => {
  const expected = { valid: false, message: 'Enter valid start and end dates and times.' }
  expect(validateBookingWindow(invalid, '2026-12-16T11:00')).toEqual(expected)
  expect(validateBookingWindow('2026-12-14T09:00', invalid)).toEqual(expected)
})

test('requires an end time even if there is a valid start time', (): void => {
  expect(validateBookingWindow('2026-12-15T10:00', '')).toEqual({
    valid: false, message: 'Choose both a start and an end date and time.',
  })
})
