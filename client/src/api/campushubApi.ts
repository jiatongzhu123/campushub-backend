import type {
  ApiErrorResponse,
  AuthSession,
  CreateReservationDTO,
  Reservation,
  Resource,
  ResourceType,
} from '../types/api'

const API_PREFIX = '/api/v1'

export class CampusHubApiError extends Error {
  readonly status: number
  readonly code: string | undefined

  constructor(status: number, message: string, code?: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'CampusHubApiError'
    this.status = status
    this.code = code
  }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  return (
    'code' in value &&
    typeof value.code === 'string' &&
    'message' in value &&
    typeof value.message === 'string'
  )
}

interface JsonResponse<T> {
  data: T
  headers: Headers
}

async function request<T>(path: string, options?: RequestInit): Promise<JsonResponse<T>> {
  let response: Response
  try {
    response = await fetch(`${API_PREFIX}${path}`, options)
  } catch (cause: unknown) {
    throw new CampusHubApiError(0, 'Unable to reach the CampusHub API.', undefined, cause)
  }

  let body: unknown
  try {
    body = await response.json() as unknown
  } catch (cause: unknown) {
    const message: string = response.ok
      ? `The CampusHub API returned an unexpected response (HTTP ${response.status}).`
      : response.status >= 500
        ? `The CampusHub service is unavailable (HTTP ${response.status}). Please try again.`
        : `The CampusHub API could not complete the request (HTTP ${response.status}).`
    throw new CampusHubApiError(
      response.status,
      message,
      undefined,
      cause,
    )
  }

  if (!response.ok) {
    const errorResponse: ApiErrorResponse | undefined = isApiErrorResponse(body)
      ? body
      : undefined
    throw new CampusHubApiError(
      response.status,
      errorResponse?.message ?? `CampusHub API request failed (HTTP ${response.status}).`,
      errorResponse?.code,
    )
  }

  return { data: body as T, headers: response.headers }
}

async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response: JsonResponse<T> = await request<T>(path, options)
  return response.data
}

async function fetchList<T>(path: string, query: URLSearchParams, options?: RequestInit): Promise<T[]> {
  const items: T[] = []
  query.set('limit', '100')
  for (;;) {
    const response: JsonResponse<T[]> = await request<T[]>(`${path}?${query}`, options)
    items.push(...response.data)
    const cursor: string | null = response.headers.get('X-Next-Cursor')
    if (cursor === null) {
      return items
    }
    if (!/^[0-9a-f]{24}$/.test(cursor) || cursor <= (query.get('after') ?? '')) {
      throw new CampusHubApiError(200, 'The CampusHub API returned an invalid list cursor.')
    }
    query.set('after', cursor)
  }
}

export async function fetchResources(type?: ResourceType, signal?: AbortSignal): Promise<Resource[]> {
  return fetchList<Resource>('/resources', new URLSearchParams(type === undefined ? {} : { type }), signal === undefined ? undefined : { signal })
}

export async function signIn(userId: string, password: string): Promise<AuthSession> {
  return requestJson<AuthSession>('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, password }),
  })
}

export async function createReservation(
  payload: CreateReservationDTO,
  accessToken: string,
): Promise<Reservation> {
  return requestJson<Reservation>('/reservations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  })
}

export async function fetchUserReservations(userId: string, accessToken: string, signal: AbortSignal): Promise<Reservation[]> {
  return fetchList<Reservation>(`/reservations/user/${encodeURIComponent(userId)}`, new URLSearchParams(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  })
}

export async function cancelReservation(reservationId: string, accessToken: string): Promise<Reservation> {
  return requestJson<Reservation>(`/reservations/${encodeURIComponent(reservationId)}/cancel`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}
