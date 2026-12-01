import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { signIn } from './api/campushubApi'
import BookingForm from './components/BookingForm'
import ResourceList from './components/ResourceList'
import UserReservations from './components/UserReservations'
import type { AuthSession, Resource } from './types/api'
import styles from './App.module.css'

function App(): ReactElement {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [signInError, setSignInError] = useState<string | null>(null)
  const [pendingSignIn, setPendingSignIn] = useState<boolean>(false)
  const signInInProgress = useRef<boolean>(false)
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null)
  const [reservationRefreshVersion, setReservationRefreshVersion] = useState<number>(0)

  useEffect((): (() => void) | undefined => {
    if (session === null) {
      return undefined
    }
    const timer = window.setTimeout((): void => {
      setSession(null)
      setSignInError('Your session has expired. Sign in again.')
    }, session.expiresIn * 1000)
    return (): void => window.clearTimeout(timer)
  }, [session])

  async function handleSignIn(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (signInInProgress.current) {
      return
    }
    const form: HTMLFormElement = event.currentTarget
    const fields = new FormData(form)
    const userId = fields.get('userId')
    const password = fields.get('password')
    const passwordInput = form.elements.namedItem('password')
    if (passwordInput instanceof HTMLInputElement) {
      passwordInput.value = ''
    }
    if (typeof userId !== 'string' || typeof password !== 'string') {
      return
    }
    signInInProgress.current = true
    setPendingSignIn(true)
    setSignInError(null)
    try {
      setSession(await signIn(userId, password))
    } catch (cause: unknown) {
      setSignInError(cause instanceof Error ? cause.message : 'Could not sign in.')
    } finally {
      signInInProgress.current = false
      setPendingSignIn(false)
    }
  }

  function handleSelectResource(resource: Resource): void {
    setSelectedResource(resource)
  }

  function handleBookingSuccess(): void {
    setReservationRefreshVersion((version: number): number => version + 1)
  }

  return (
    <main className={styles['app-shell']}>
      <header className={styles['app-header']}>
        <p className={styles.eyebrow}>Campus resources</p>
        <h1>CampusHub</h1>
        <p>Find a space or piece of equipment and request the time you need.</p>
      </header>

      <section className={`${styles.panel} ${styles['account-panel']}`} aria-labelledby="sign-in-heading">
        <div>
          <h2 id="sign-in-heading">Your account</h2>
          {session === null && <p className={styles['helper-text']}>Sign in to manage your bookings.</p>}
        </div>
        {session === null ? (
          <form className={styles['sign-in-form']} onSubmit={handleSignIn}>
            <label htmlFor="sign-in-user-id">User ID</label>
            <input id="sign-in-user-id" name="userId" type="text" autoComplete="username" maxLength={128} required />
            <label htmlFor="sign-in-password">Password</label>
            <input id="sign-in-password" name="password" type="password" autoComplete="current-password" required />
            <button className={styles['primary-button']} type="submit" disabled={pendingSignIn}>
              {pendingSignIn ? 'Signing in…' : 'Sign in'}
            </button>
            {signInError !== null && <p className={`${styles.feedback} ${styles['feedback-error']}`} role="alert">{signInError}</p>}
          </form>
        ) : (
          <div className={styles['account-controls']}>
            <p className={styles['current-user']}>Signed in as <strong>{session.userId}</strong></p>
            <button className={styles['secondary-button']} type="button" onClick={(): void => setSession(null)}>Sign out</button>
          </div>
        )}
      </section>

      <div className={styles['app-grid']}>
        <ResourceList
          selectedResourceId={selectedResource?.id ?? null}
          onSelectResource={handleSelectResource}
        />
        <BookingForm
          key={`${selectedResource?.id ?? 'none'}:${session?.userId ?? ''}`}
          resource={selectedResource}
          session={session}
          onBookingSuccess={handleBookingSuccess}
        />
      </div>

      <UserReservations
        key={session?.userId ?? ''}
        session={session}
        refreshVersion={reservationRefreshVersion}
      />
    </main>
  )
}

export default App
