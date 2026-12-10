import { act, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { mockFetch, room } from './fixtures'

test('the application entry point mounts CampusHub and loads resources', async (): Promise<void> => {
  const fetchMock = mockFetch((request: Request): Response => {
    expect(request.method).toBe('GET')
    expect(new URL(request.url).pathname).toBe('/api/v1/resources')
    return Response.json([room])
  })
  const root = document.createElement('div')
  root.id = 'root'
  document.body.append(root)

  await act(async (): Promise<void> => {
    await import('../../src/main.tsx')
  })

  expect(root.contains(screen.getByRole('heading', { name: 'CampusHub' }))).toBe(true)
  expect(screen.queryByRole('heading', { name: room.name })).not.toBeNull()
  expect(screen.queryByText('Sign in to view your bookings.')).not.toBeNull()
  expect(fetchMock).toHaveBeenCalled()
})
