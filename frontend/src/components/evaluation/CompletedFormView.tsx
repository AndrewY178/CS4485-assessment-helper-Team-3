import { useEffect, useState } from 'react'
import { getCompletedEvaluation } from '../../api/evaluations'
import { useAuth } from '../../context/AuthContext'
import type { EvaluationRecord } from '../../types/evaluation'
import EvaluationQuestions from './EvaluationQuestions'
import '../../styles/evaluation.css'

interface CompletedFormViewProps {
  meetingId: number
  onBack: () => void
}

// signature times are stored in UTC without a zone suffix
function formatSignedAt(value: string | null) {
  if (!value) return ''
  return new Date(`${value}Z`).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

export default function CompletedFormView({ meetingId, onBack }: CompletedFormViewProps) {
  const { token } = useAuth()
  const [evaluation, setEvaluation] = useState<EvaluationRecord | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    getCompletedEvaluation(meetingId, token, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setEvaluation(result.evaluation)
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this form.')
        }
      })
    return () => controller.abort()
  }, [meetingId, token])

  return (
    <section className="screen-page participant-page observation-page">
      <button className="button button--outline completed-form__back" onClick={onBack} type="button">
        Back to tracking
      </button>
      <header className="participant-header">
        <div>
          <span className="status-label status-label--complete">COMPLETE</span>
          <h1>Observation form</h1>
          <p>Read-only. Both the observer and the observee have signed.</p>
        </div>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && !evaluation && <p role="status">Loading form…</p>}
      {evaluation && (
        <>
          <section className="observation-ratings" aria-labelledby="completed-form-title">
            <h2 id="completed-form-title">{evaluation.course.code} · {evaluation.course.title}</h2>
            <p>
              {evaluation.semester} · {evaluation.observee.name} observed {evaluation.meetingDate} by{' '}
              {evaluation.observer.name}
            </p>
            <EvaluationQuestions answers={evaluation.answers} editable={false} questions={evaluation.questions} />
            <article className="rating-row rating-row--comments">
              <div>
                <h3>Observee response</h3>
                <p>{evaluation.observeeResponse || 'No response added.'}</p>
              </div>
            </article>
          </section>
          <p className="signed-confirmation">
            Observer: {evaluation.observerSignature.name} · {formatSignedAt(evaluation.observerSignature.signedAt)}
            <br />
            Observee: {evaluation.observeeSignature.name} · {formatSignedAt(evaluation.observeeSignature.signedAt)}
          </p>
        </>
      )}
    </section>
  )
}
