import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import App from '../../src/App'
import BookingForm from '../../src/components/BookingForm'
import UserReservations from '../../src/components/UserReservations'
import type { AuthSession, Reservation } from '../../src/types/api'
import { deferred, mockFetch, printer, reservation, room, session } from './fixtures'

function fillDates(start: string, end: string): void {
  fireEvent.change(screen.getByLabelText('Start date and time'), { target: { value: start } })
  fireEvent.change(screen.getByLabelText('End date and time'), { target: { value: end } })
}

function bookingButton(name: string = 'Request booking'): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement
}

test('successful bookings send local times as ISO strings and refresh My Bookings', async (): Promise<void> => {
  const booking = deferred<Response>()
  const created: Reservation = {
    ...reservation,
    startTime: new Date(2026, 11, 15, 10).toISOString(),
    endTime: new Date(2026, 11, 15, 11).toISOString(),
  }
  let saved: Reservation[] = []
  let submissions = 0
  let reads = 0
  mockFetch(async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname
    if (path === '/api/v1/resources') return Response.json([room])
    if (path === '/api/v1/auth/login') return Response.json(session)
    expect(request.headers.get('Authorization')).toBe('Bearer ' + session.accessToken)
    if (path === '/api/v1/reservations') {
      submissions += 1
      expect(request.method).toBe('POST')
      expect(request.headers.get('Content-Type')).toBe('application/json')
      expect(await request.json()).toEqual({
        resourceId: room.id, userId: session.userId, startTime: created.startTime, endTime: created.endTime,
      })
      return booking.promise
    }
    expect(path).toBe('/api/v1/reservations/user/student%40example.edu')
    reads += 1
    return Response.json(saved)
  })

  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Select resource' }))
  fireEvent.change(screen.getByLabelText('User ID'), { target: { value: session.userId } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'local-test-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  await screen.findByText('You have no bookings.')

  fillDates('2026-12-15T10:00', '2026-12-15T11:00')
  fireEvent.click(bookingButton())
  expect(bookingButton('Creating booking…').disabled).toBe(true)
  expect(screen.queryByText('Submitting your booking…')).not.toBeNull()
  fireEvent.submit(bookingButton('Creating booking…').form!)
  expect(submissions).toBe(1)

  saved = [created]
  await act(async (): Promise<void> => booking.resolve(Response.json(created, { status: 201 })))
  const bookings = within(screen.getByRole('region', { name: 'My Bookings' }))
  expect(bookings.queryByRole('heading', { name: 'Active bookings' })).not.toBeNull()
  expect(bookings.getByRole('listitem').textContent).toContain('Resource ID: ' + room.id)
  expect(bookings.queryByText('PENDING')).not.toBeNull()
  expect(screen.queryByText('Booking created. It now appears in My Bookings.')).not.toBeNull()
  expect((screen.getByLabelText('Start date and time') as HTMLInputElement).value).toBe('')
  expect((screen.getByLabelText('End date and time') as HTMLInputElement).value).toBe('')
  expect(bookingButton().disabled).toBe(false)
  expect(reads).toBe(2)
})

test('blocks unavailable or signed-out bookings and validates dates before calling the API', (): void => {
  const fetchMock = mockFetch((): Response => { throw new Error('Invalid forms must not fetch') })
  const onBookingSuccess = vi.fn<() => void>()
  const view = render(<BookingForm resource={null} session={null} onBookingSuccess={onBookingSuccess} />)
  expect(bookingButton().disabled).toBe(true)
  fireEvent.submit(bookingButton().form!)
  expect(screen.getByRole('alert').textContent).toBe('Select an available resource first.')

  view.rerender(<BookingForm resource={printer} session={session} onBookingSuccess={onBookingSuccess} />)
  expect(bookingButton().disabled).toBe(true)
  fireEvent.submit(bookingButton().form!)
  expect(screen.getByRole('alert').textContent).toBe('Select an available resource first.')

  view.rerender(<BookingForm resource={room} session={null} onBookingSuccess={onBookingSuccess} />)
  expect(bookingButton().disabled).toBe(true)
  fireEvent.submit(bookingButton().form!)
  expect(screen.getByRole('alert').textContent).toBe('Sign in before booking.')

  view.rerender(<BookingForm resource={room} session={session} onBookingSuccess={onBookingSuccess} />)
  fireEvent.submit(bookingButton().form!)
  expect(screen.getByRole('alert').textContent).toBe('Choose both a start and an end date and time.')
  fillDates('2026-12-15T11:00', '2026-12-15T10:00')
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(bookingButton())
  expect(screen.getByRole('alert').textContent).toBe('End time must be later than start time.')
  expect(fetchMock).not.toHaveBeenCalled()
  expect(onBookingSuccess).not.toHaveBeenCalled()
})

interface BookingFailure {
  status: number
  code: string
  message: string
  feedback: string
}

const bookingFailures: BookingFailure[] = [
  {
    status: 409, code: 'DOUBLE_BOOKING', message: 'Slot taken.',
    feedback: 'This resource is already reserved for that time window. Choose different times and try again.',
  },
  { status: 409, code: 'RESOURCE_UNAVAILABLE', message: 'Resource unavailable.', feedback: 'Resource unavailable.' },
  { status: 400, code: 'VALIDATION_ERROR', message: 'Check the dates.', feedback: 'Please check your booking details. Check the dates.' },
  { status: 500, code: 'INTERNAL_ERROR', message: 'Unexpected error.', feedback: 'The booking service encountered an error. Please try again later.' },
  { status: 401, code: 'UNAUTHENTICATED', message: 'Sign in to access reservations.', feedback: 'Sign in to access reservations.' },
  { status: 0, code: 'OFFLINE', message: 'Offline.', feedback: 'The booking service could not be reached. Check your connection and try again.' },
]

test.each(bookingFailures)('shows booking feedback for $code and retains the selected time', async (failure: BookingFailure): Promise<void> => {
  const onBookingSuccess = vi.fn<() => void>()
  mockFetch((request: Request): Response => {
    expect(request.method).toBe('POST')
    expect(new URL(request.url).pathname).toBe('/api/v1/reservations')
    if (failure.status === 0) throw new TypeError(failure.message)
    return Response.json({ code: failure.code, message: failure.message }, { status: failure.status })
  })
  render(<BookingForm resource={room} session={session} onBookingSuccess={onBookingSuccess} />)
  fillDates('2026-12-15T10:00', '2026-12-15T11:00')
  fireEvent.click(bookingButton())
  expect((await screen.findByRole('alert')).textContent).toBe(failure.feedback)
  expect((screen.getByLabelText('Start date and time') as HTMLInputElement).value).toBe('2026-12-15T10:00')
  expect(bookingButton().disabled).toBe(false)
  expect(onBookingSuccess).not.toHaveBeenCalled()
})

test('a completed booking still notifies the parent when its form was unmounted', async (): Promise<void> => {
  const pending = deferred<Response>()
  const onBookingSuccess = vi.fn<() => void>()
  mockFetch((request: Request): Promise<Response> => {
    expect(request.method).toBe('POST')
    return pending.promise
  })
  const view = render(<BookingForm resource={room} session={session} onBookingSuccess={onBookingSuccess} />)
  fillDates('2026-12-15T10:00', '2026-12-15T11:00')
  fireEvent.click(bookingButton())
  view.unmount()
  await act(async (): Promise<void> => pending.resolve(Response.json(reservation, { status: 201 })))
  expect(onBookingSuccess).toHaveBeenCalledOnce()
})

test('retries loading bookings and moves a cancelled reservation out of the active list', async (): Promise<void> => {
  const cancellation = deferred<Response>()
  const cancelled: Reservation = { ...reservation, status: 'CANCELLED' }
  const confirmed: Reservation = { ...reservation, id: '000000000000000000000102', resourceId: printer.id, status: 'CONFIRMED' }
  let reservations = [reservation, confirmed]
  let reads = 0
  let writes = 0
  mockFetch((request: Request): Response | Promise<Response> => {
    expect(request.headers.get('Authorization')).toBe('Bearer ' + session.accessToken)
    if (request.method === 'PATCH') {
      expect(new URL(request.url).pathname).toBe('/api/v1/reservations/' + reservation.id + '/cancel')
      writes += 1
      if (writes === 1) throw new TypeError('connection lost')
      return cancellation.promise
    }
    expect(request.method).toBe('GET')
    reads += 1
    if (reads === 1) return Response.json({ code: 'INTERNAL_ERROR', message: 'Could not load bookings.' }, { status: 500 })
    return Response.json(reservations)
  })

  render(<UserReservations session={session} refreshVersion={0} />)
  expect(screen.getByRole('status').textContent).toBe('Loading bookings…')
  expect((await screen.findByRole('alert')).textContent).toContain('Could not load bookings.')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  const pending = within((await screen.findByText('PENDING')).closest('li')!)
  expect(screen.queryByText('CONFIRMED')).not.toBeNull()
  fireEvent.click(pending.getByRole('button', { name: 'Cancel reservation' }))
  expect((await screen.findByRole('alert')).textContent).toBe('The booking service could not be reached. Check your connection and try again.')

  fireEvent.click(pending.getByRole('button', { name: 'Cancel reservation' }))
  const cancelling = pending.getByRole('button', { name: 'Cancelling…' })
  expect(cancelling.hasAttribute('disabled')).toBe(true)
  const otherCancel = screen.getByRole('button', { name: 'Cancel reservation' })
  expect(otherCancel.hasAttribute('disabled')).toBe(true)
  fireEvent.click(otherCancel)
  expect(writes).toBe(2)

  reservations = [cancelled, confirmed]
  await act(async (): Promise<void> => cancellation.resolve(Response.json(cancelled)))
  expect(screen.queryByText('Reservation cancelled successfully.')).not.toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText('PENDING')).toBeNull()
  const cancelledCard = within(screen.getByText('CANCELLED').closest('li')!)
  expect(cancelledCard.queryByRole('button', { name: 'Cancel reservation' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Cancelled bookings' })).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Cancel reservation' }).hasAttribute('disabled')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Refresh bookings' }))
  await screen.findByText('CONFIRMED')
  expect(reads).toBe(4)
})

test('cancels stale reservation reads when the account changes or the list unmounts', async (): Promise<void> => {
  const first = deferred<Response>()
  const second = deferred<Response>()
  const signals: AbortSignal[] = []
  const nextViewer: AuthSession = { ...session, userId: 'next-student', accessToken: 'next-token' }
  const finalViewer: AuthSession = { ...session, userId: 'third-student', accessToken: 'third-token' }
  mockFetch((request: Request): Response | Promise<Response> => {
    signals.push(request.signal)
    if (signals.length === 1) return first.promise
    if (signals.length === 2) return second.promise
    expect(request.headers.get('Authorization')).toBe('Bearer third-token')
    return Response.json([])
  })
  const view = render(<UserReservations session={session} refreshVersion={0} />)
  view.rerender(<UserReservations session={nextViewer} refreshVersion={0} />)
  view.rerender(<UserReservations session={finalViewer} refreshVersion={0} />)
  await screen.findByText('You have no bookings.')
  expect(signals.map((signal: AbortSignal): boolean => signal.aborted)).toEqual([true, true, false])
  await act(async (): Promise<void> => {
    first.resolve(Response.json([reservation]))
    second.reject(new TypeError('late failure'))
  })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('listitem')).toBeNull()
  expect(screen.queryByText('You have no bookings.')).not.toBeNull()
  view.unmount()
  expect(signals[2]?.aborted).toBe(true)
})
