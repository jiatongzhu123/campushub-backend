import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import App from '../../src/App'
import { deferred, mockFetch, printer, room, session } from './fixtures'

function account(): HTMLElement {
  return screen.getByRole('region', { name: 'Your account' })
}

function submitSignIn(): void {
  fireEvent.change(within(account()).getByLabelText('User ID'), { target: { value: session.userId } })
  fireEvent.change(within(account()).getByLabelText('Password'), { target: { value: 'local-test-password' } })
  fireEvent.click(within(account()).getByRole('button', { name: 'Sign in' }))
}

test('shows resource loading, retries after a network failure, and filters available cards', async (): Promise<void> => {
  const pending = deferred<Response>()
  const requestedTypes: Array<string | null> = []
  mockFetch((request: Request): Response | Promise<Response> => {
    const url = new URL(request.url)
    expect(url.pathname).toBe('/api/v1/resources')
    expect(url.searchParams.get('limit')).toBe('100')
    const type = url.searchParams.get('type')
    requestedTypes.push(type)
    if (requestedTypes.length === 1) return pending.promise
    if (type === 'ROOM') return Response.json([room])
    if (type === 'LAB') return Response.json([])
    return Response.json([room, printer])
  })

  render(<App />)
  const resources = within(screen.getByRole('region', { name: 'Campus resources' }))
  const booking = within(screen.getByRole('region', { name: 'Book a resource' }))
  expect(resources.getByRole('status').textContent).toBe('Loading resources…')
  expect(booking.queryByText('Select an available resource from the list to begin.')).not.toBeNull()

  await act(async (): Promise<void> => pending.reject(new TypeError('offline')))
  expect(resources.getByRole('alert').textContent).toContain('Unable to reach the CampusHub API.')
  fireEvent.click(resources.getByRole('button', { name: 'Try again' }))
  await resources.findByRole('heading', { name: printer.name })
  const unavailable = resources.getAllByRole('article').find((card: HTMLElement): boolean =>
    within(card).queryByRole('heading', { name: printer.name }) !== null,
  )
  expect(unavailable).toBeDefined()
  expect(within(unavailable!).getByRole<HTMLButtonElement>('button', { name: 'Select resource' }).disabled).toBe(true)

  const rooms = resources.getByRole('button', { name: 'Rooms' })
  fireEvent.click(rooms)
  await resources.findByRole('heading', { name: room.name })
  expect(rooms.getAttribute('aria-pressed')).toBe('true')
  expect(resources.queryByRole('heading', { name: printer.name })).toBeNull()
  fireEvent.click(rooms)
  fireEvent.click(resources.getByRole('button', { name: 'Select resource' }))
  expect(resources.getByRole('button', { name: 'Selected' }).getAttribute('aria-pressed')).toBe('true')
  const selectedBooking = within(screen.getByRole('region', { name: 'Book a resource' }))
  expect(selectedBooking.queryByText(room.name)).not.toBeNull()
  expect(selectedBooking.getByRole<HTMLButtonElement>('button', { name: 'Request booking' }).disabled).toBe(true)

  fireEvent.click(resources.getByRole('button', { name: 'Labs' }))
  await resources.findByText('No resources match this filter.')
  expect(requestedTypes).toEqual([null, null, 'ROOM', 'LAB'])
})

test('aborts superseded resource reads and ignores late successes and failures', async (): Promise<void> => {
  const all = deferred<Response>()
  const rooms = deferred<Response>()
  const signals = new Map<string | null, AbortSignal>()
  mockFetch((request: Request): Response | Promise<Response> => {
    const type = new URL(request.url).searchParams.get('type')
    signals.set(type, request.signal)
    if (type === null) return all.promise
    if (type === 'ROOM') return rooms.promise
    return Response.json([printer])
  })

  const view = render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Rooms' }))
  fireEvent.click(screen.getByRole('button', { name: 'Equipment' }))
  await screen.findByRole('heading', { name: printer.name })
  expect(signals.get(null)?.aborted).toBe(true)
  expect(signals.get('ROOM')?.aborted).toBe(true)

  await act(async (): Promise<void> => {
    all.resolve(Response.json([room]))
    rooms.reject(new TypeError('late network error'))
  })
  expect(screen.queryByRole('heading', { name: room.name })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('heading', { name: printer.name })).not.toBeNull()
  view.unmount()
  expect(signals.get('EQUIPMENT')?.aborted).toBe(true)
})

test('clears the password, prevents a duplicate sign-in, and retries invalid credentials', async (): Promise<void> => {
  const firstLogin = deferred<Response>()
  const bookings = deferred<Response>()
  const loginBodies: unknown[] = []
  const bookingSignals: AbortSignal[] = []
  mockFetch(async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname
    if (path === '/api/v1/resources') return Response.json([])
    if (path === '/api/v1/auth/login') {
      expect(request.method).toBe('POST')
      expect(request.headers.get('Content-Type')).toBe('application/json')
      loginBodies.push(await request.json())
      return loginBodies.length === 1 ? firstLogin.promise : Response.json(session)
    }
    expect(path).toBe('/api/v1/reservations/user/student%40example.edu')
    expect(request.headers.get('Authorization')).toBe('Bearer ' + session.accessToken)
    bookingSignals.push(request.signal)
    return bookings.promise
  })

  render(<App />)
  submitSignIn()
  const password = within(account()).getByLabelText<HTMLInputElement>('Password')
  expect(password.value).toBe('')
  expect(within(account()).getByRole<HTMLButtonElement>('button', { name: 'Signing in…' }).disabled).toBe(true)
  fireEvent.submit(password.form!)
  await act(async (): Promise<void> => firstLogin.resolve(Response.json(
    { code: 'INVALID_CREDENTIALS', message: 'The user ID or password is incorrect.' }, { status: 401 },
  )))
  expect(within(account()).getByRole('alert').textContent).toBe('The user ID or password is incorrect.')
  expect(loginBodies).toEqual([{ userId: session.userId, password: 'local-test-password' }])

  submitSignIn()
  const signOut = await within(account()).findByRole('button', { name: 'Sign out' })
  expect(loginBodies).toHaveLength(2)
  expect(within(account()).queryByRole('alert')).toBeNull()
  expect(within(account()).queryByText(session.userId)).not.toBeNull()
  expect(screen.queryByText('Loading bookings…')).not.toBeNull()
  fireEvent.click(signOut)
  expect(bookingSignals).toHaveLength(1)
  expect(bookingSignals[0]?.aborted).toBe(true)

  await act(async (): Promise<void> => bookings.resolve(Response.json([])))
  expect(screen.queryByText('Sign in to view your bookings.')).not.toBeNull()
  expect(screen.queryByText('You have no bookings.')).toBeNull()
})

test('expires the in-memory session and disables booking until the user signs in again', async (): Promise<void> => {
  mockFetch((request: Request): Response => {
    const path = new URL(request.url).pathname
    if (path === '/api/v1/resources') return Response.json([room])
    if (path === '/api/v1/auth/login') return Response.json({ ...session, expiresIn: 2 })
    expect(path).toBe('/api/v1/reservations/user/student%40example.edu')
    return Response.json([])
  })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Select resource' }))
  vi.useFakeTimers()
  await act(async (): Promise<void> => submitSignIn())
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Request booking' }).disabled).toBe(false)
  await act(async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(1_999)
  })
  expect(within(account()).queryByRole('button', { name: 'Sign out' })).not.toBeNull()
  await act(async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(within(account()).getByRole('alert').textContent).toBe('Your session has expired. Sign in again.')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Request booking' }).disabled).toBe(true)
  expect(screen.queryByText('Sign in to view your bookings.')).not.toBeNull()
})
