import { SignerNoAnswer } from '@estiva-app/identity'

/**
 * What a failed write says. Estiva ID not answering (EST-7) reads as plain
 * words, never the error's own text, which can carry an HTTP status.
 */
export function failureReason(error: unknown): string {
  if (error instanceof SignerNoAnswer) return 'Estiva ID did not answer. Try again.'
  if (error instanceof Error) return error.message
  return String(error)
}
