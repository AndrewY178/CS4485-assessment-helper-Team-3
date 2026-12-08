export type TrackingStatus =
  | 'observer-needed'
  | 'scheduled'
  | 'report-pending'
  | 'completed'
  | 'canceled'
  | 'needs-attention'

export interface TrackingRequestCounts {
  approved: number
  pending: number
  accepted: number
  declined: number
  confirmed: number
  canceled: number
  notSelected: number
  expired: number
}

export interface TrackingObservation {
  observeeId: number
  observeeName: string
  courseId: number | null
  courseCode: string | null
  courseName: string | null
  meetingId: number | null
  meetingDate: string | null
  observerId: number | null
  observerName: string | null
  requestCounts: TrackingRequestCounts
  reportExists: boolean
  formAvailable: boolean // both people have signed the observation form
  status: TrackingStatus
}

export interface TrackingResponse {
  signupSemester: string
  observations: TrackingObservation[]
}
