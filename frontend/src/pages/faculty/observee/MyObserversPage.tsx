import { useEffect, useState } from 'react'
import { ApiError } from '../../../api/auth'
import { getObservees } from '../../../api/observees'
import {
  confirmObserver,
  getObserverList,
  requestAdditionalObservers,
  sendObserverRequests,
} from '../../../api/observers'
import { useAuth } from '../../../context/AuthContext'
import type { ObserveeResponse, ObserverCandidateResponse } from '../../../types/api'

function formatTime(time: string | null): string {
  if (!time) return '—'

  const [hours, minutes] = time.split(':').map(Number)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return time

  const suffix = hours >= 12 ? 'PM' : 'AM'
  const displayHour = hours % 12 || 12

  return `${displayHour}:${String(minutes).padStart(2, '0')} ${suffix}`
}

function formatObserveeCourse(observee: ObserveeResponse): string {
  const code = [observee.course_department, observee.course_number]
    .filter(Boolean)
    .join(' ')
  const course = observee.section_number
    ? [code, observee.section_number].filter(Boolean).join('.')
    : code
  const start = formatTime(observee.course_start_time)
  const end = formatTime(observee.course_end_time)
  const time = start !== '—' && end !== '—' ? `${start}–${end}` : ''
  const meeting = [observee.course_day, time].filter(Boolean).join(' ')
  const label = [course, meeting].filter(Boolean).join(' - ')

  return label || '—'
}

function formatSelectedDate(value: string | null | undefined): string {
  if (!value) return '—'

  const parsed = Date.parse(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed)) return value

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parsed)
}

export default function MyObserversPage() {
  const { token, userId } = useAuth()
  const [observers, setObservers] = useState<ObserverCandidateResponse[]>([])
  const [courseLabel, setCourseLabel] = useState('—')
  const [selected, setSelected] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const [isEscalating, setIsEscalating] = useState(false)
  const [escalationSent, setEscalationSent] = useState(false)
  const [acceptingId, setAcceptingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [signupSemester, setSignupSemester] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function loadObservers() {
      if (!userId || !token) {
        if (!cancelled) {
          setObservers([])
          setCourseLabel('—')
          setError('Your session is unavailable. Please sign in again.')
          setIsLoading(false)
        }
        return
      }

      try {
        setIsLoading(true)
        setError(null)

        const observees = await getObservees(token)
        const me = observees.find((row) => String(row.id) === String(userId))
        const signupSemester = me?.signup_sem ?? ''

        if (!me || !signupSemester) {
          if (!cancelled) {
            setObservers([])
            setCourseLabel('—')
            setError('No sign-up was found for your account.')
          }
          return
        }

        const available = await getObserverList(String(me.id), signupSemester, token)

        if (!cancelled) {
          setObservers(available)
          setCourseLabel(formatObserveeCourse(me))
          setSignupSemester(signupSemester)
          setSelected([])
        }
      } catch (caught) {
        if (!cancelled) {
          setObservers([])
          setCourseLabel('—')
          setError(
            caught instanceof ApiError
              ? caught.message
              : 'Unable to load observers.',
          )
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void loadObservers()

    return () => {
      cancelled = true
    }
  }, [token, userId])

  function toggleObserver(id: string) {
    if (observers.some((observer) => observer.status === 'confirmed')) return

    setSelected((current) =>
      current.includes(id)
        ? current.filter((observerId) => observerId !== id)
        : [...current, id],
    )
  }

  async function sendRequests() {
    if (observers.some((observer) => observer.status === 'confirmed')) {
      setNotice('An observation is already scheduled, so another observer cannot be selected.')
      return
    }
    if (!userId || !signupSemester || !token) {
      setNotice('Your session or sign-up is unavailable. Please sign in again.')
      return
    }
    if (selected.length === 0) {
      setNotice('Select at least one observer.')
      return
    }

    try {
      setIsSending(true)
      const result = await sendObserverRequests(userId, signupSemester, selected, token)
      const available = await getObserverList(userId, signupSemester, token)
      setObservers(available)
      setSelected([])

      const sentNames = result.sent
        .map((observer) => observer.professor_name ?? '—')
        .join(', ')
      const saved = `Request sent to ${sentNames}.`
      setNotice(
        result.emailError
          ? `${saved} The in-app notifications were saved, but one or more emails could not be sent: ${result.emailError}`
          : saved,
      )
    } catch (caught) {
      setNotice(
        caught instanceof ApiError
          ? caught.message
          : 'Unable to send the request.',
      )
    } finally {
      setIsSending(false)
    }
  }

  async function notifyAssessmentCommittee() {
    if (!signupSemester || !token) {
      setNotice('Your session is unavailable. Please sign in again.')
      return
    }

    try {
      setIsEscalating(true)
      const result = await requestAdditionalObservers(signupSemester, token)
      setEscalationSent(true)
      setNotice(
        result.emailError
          ? 'The Assessment Committee was notified in Messages, but one or more emails could not be sent.'
          : 'The Assessment Committee has been notified and will help find additional observers.',
      )
    } catch (caught) {
      setNotice(
        caught instanceof ApiError
          ? caught.message
          : 'Unable to notify the Assessment Committee.',
      )
    } finally {
      setIsEscalating(false)
    }
  }

  async function acceptScheduledObserver(observerId: string) {
    if (!token || !signupSemester) {
      setNotice('Your session is unavailable. Please sign in again.')
      return
    }
    if (observers.some((observer) => observer.status === 'confirmed')) {
      setNotice('An observation is already scheduled, so another observer cannot be selected.')
      return
    }

    try {
      setAcceptingId(observerId)
      const result = await confirmObserver(signupSemester, observerId, token)
      const available = userId
        ? await getObserverList(userId, signupSemester, token)
        : observers
      setObservers(available)
      setSelected([])
      setNotice(
        result.emailError
          ? 'The in-app notifications were saved, but one or more emails could not be sent.'
          : '',
      )
    } catch (caught) {
      setNotice(
        caught instanceof ApiError
          ? caught.message
          : 'Unable to accept this observer.',
      )
    } finally {
      setAcceptingId(null)
    }
  }

  function requestStatusLabel(observer: ObserverCandidateResponse) {
    if (observer.status === 'accepted') return formatSelectedDate(observer.selected_date)
    if (observer.status === 'pending') return 'Pending'
    if (observer.status === 'declined') return 'Declined'
    if (observer.status === 'expired') return 'Expired'
    if (observer.status === 'confirmed') return `Confirmed ${formatSelectedDate(observer.selected_date)}`
    if (observer.status === 'not_selected') return 'Not selected'
    if ((observer.currentObservationCount ?? 0) >= 3) return 'Already observing 3 classes'
    if (observer.status === 'approved') return 'Ready to request'
    if (observer.status === 'generated') return 'Waiting for committee approval'
    return '—'
  }

  const scheduled = observers.filter((observer) => observer.status === 'confirmed')
  const awaitingAccept = observers.filter((observer) => observer.status === 'accepted')
  const invitedObservers = observers.filter((observer) =>
    ['pending', 'accepted', 'declined', 'expired'].includes(observer.status ?? ''),
  )
  const allInvitedObserversDeclined = invitedObservers.length > 0
    && invitedObservers.every((observer) =>
      observer.status === 'declined' || observer.status === 'expired',
    )
  const isScheduled = scheduled.length > 0
  const scheduledName = scheduled.map((observer) => observer.professor_name ?? '—').join(', ')
  const scheduledDate = scheduled
    .map((observer) => formatSelectedDate(observer.selected_date ?? null))
    .join(', ')

  return (
    <section className="screen-page participant-page observers-page">
      <header className="participant-header">
        <div>
          <p className="participant-course">{courseLabel}</p>
          <h1>{isScheduled ? 'Your observer is confirmed' : 'Your observer list is ready'}</h1>
          <p>
            {isScheduled
              ? 'Your observation has been scheduled. Review your observer and request history below.'
              : 'Send a request to one or more observers. After an observer accepts a date, accept them here to schedule the observation. Requests expire after 48 hours.'}
          </p>
        </div>
      </header>

      {isScheduled && (
        <section aria-label="Scheduled observer" className="confirmed-observer-banner" role="status">
          <div>
            <strong>{scheduledName} is your selected observer</strong>
            <p>Your observation is set for {scheduledDate}. Another observer cannot be selected.</p>
          </div>
        </section>
      )}

      {!isScheduled && awaitingAccept.length > 0 && (
        <section aria-label="Observers waiting for your acceptance" className="confirmed-observer-banner">
          <div>
            <strong>
              {awaitingAccept.map((observer) => observer.professor_name ?? '—').join(', ')}{' '}
              {awaitingAccept.length === 1 ? 'accepted a date' : 'accepted dates'}
            </strong>
            <p>Accept one of them to schedule the observation. Only one observer can be scheduled.</p>
          </div>
        </section>
      )}

      {notice && <p className="inline-notice" role="status">{notice}</p>}

      {isLoading && <p>Loading your observers...</p>}

      {error && <p role="alert">{error}</p>}

      {!isLoading && !error && observers.length === 0 && (
        <p>No observers were found for your sign-up.</p>
      )}

      {!isLoading && !error && observers.length > 0 && (
        <div className="observer-list-scroll">
          <table className={`screen-table observer-list-table${isScheduled ? ' observer-list-table--scheduled' : ''}`}>
            <thead>
              <tr>
                {!isScheduled && <th scope="col"><span className="visually-hidden">Select</span></th>}
                <th scope="col">Observer</th>
                <th scope="col">Teaches</th>
                <th scope="col">Request status</th>
              </tr>
            </thead>
            <tbody>
              {observers.map((observer) => {
                const observerId = String(observer.observer_id)
                const name = observer.professor_name ?? '—'
                const atCapacity = (observer.currentObservationCount ?? 0) >= 3
                const canRequest = observer.status === 'approved' && !atCapacity && !isScheduled
                const canAccept = observer.status === 'accepted' && !isScheduled

                return (
                  <tr key={observerId}>
                    {!isScheduled && <td>
                      <input
                        aria-label={`Select ${name}`}
                        checked={selected.includes(observerId)}
                        disabled={!canRequest}
                        onChange={() => toggleObserver(observerId)}
                        type="checkbox"
                      />
                    </td>}
                    <td>{name}</td>
                    <td>{observer.teaches || '—'}</td>
                    <td>
                      {requestStatusLabel(observer)}
                      {canAccept && (
                        <button
                          className="button button--primary observer-accept"
                          disabled={acceptingId !== null}
                          onClick={() => acceptScheduledObserver(observerId)}
                          type="button"
                        >
                          {acceptingId === observerId ? 'Accepting...' : 'Accept'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {!isScheduled && (
        <footer className="observer-list-actions">
          <p>
            {/* TODO: needs backend field */}
            Requests include your dates: —
          </p>
          <button className="button button--outline" disabled={isSending} onClick={sendRequests} type="button">
            {isSending ? 'Sending request...' : 'Send request to selected'}
          </button>
        </footer>
      )}

      {allInvitedObserversDeclined && !isScheduled && (
        <p className="observer-list-help">
          {escalationSent
            ? 'The Assessment Committee has been notified.'
            : 'All invited observers declined or their requests expired.'}{' '}
          {!escalationSent && (
            <button
              className="button button--outline"
              disabled={isEscalating}
              onClick={notifyAssessmentCommittee}
              type="button"
            >
              {isEscalating ? 'Notifying...' : 'Ask the Assessment Committee for help'}
            </button>
          )}
        </p>
      )}
    </section>
  )
}
