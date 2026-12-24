// One error shape for every refusal. Codes follow the engineering pack's register (E01 to E17) plus E00 and E99.
export class ApiError extends Error {
  status: number; code: string; retryable: boolean; extra: Record<string, unknown>
  constructor(status: number, code: string, message: string, retryable = false, extra: Record<string, unknown> = {}) {
    super(message); this.status = status; this.code = code; this.retryable = retryable; this.extra = extra
  }
}
export const signIn = () => new ApiError(401, 'E13', 'Sign in again to continue.')
/** The same answer for "not yours" and "does not exist", so a refusal reveals nothing. */
export const notFound = () => new ApiError(404, 'E14', 'Not found.')
export const noAccess = () => new ApiError(403, 'E14', 'This account cannot be used.')
export const field = (message: string) => new ApiError(422, 'E00', message)
export const changed = () => new ApiError(412, 'E15', 'This record has changed. Reload it before saving.')
/** Photos are switched on per account (Stage 2 design, decision 4). */
export const photosOff = () => new ApiError(403, 'E18', 'Photos are not switched on for this account.')
/** The member has not yet accepted the notice that covers photos. */
export const noticeFirst = () => new ApiError(409, 'E19', 'Read and accept the current privacy notice first.')
export const unexpected = () => new ApiError(500, 'E99', 'Something went wrong. Nothing was saved.', true)
