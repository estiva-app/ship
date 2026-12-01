import { refusalReason } from '@estiva-app/conversation'
import type { Failure } from '@estiva-app/platform'
import type { WriteResult } from '@/api'
import { isRateLimited, isRelayBusy, retryHintMs } from '@/lib/relayBudget'

/**
 * An error says what failed from the reporter's fixed list (`not-saved`), so it reaches Sentry without the text, which
 * carries titles and the relay's words (PROD-5). Omitted → reported as `unnamed`; `null` → the person's own slip ("A
 * team needs a name."), not a failure, never reported.
 */
export type Say = (text: string, tone?: 'ok' | 'error', failure?: Failure | null) => void

/**
 * A description's `say`: a refusal that comes back once the description has
 * gone from the page names the file, in Leaf's words, since there is no line
 * under the field left to say it and the toast may be read on another page
 * (LTX-3). `left` is read when the relay answers, not when the save went out.
 */
export function sayOnceLeft(say: Say, title: string, left?: () => boolean): Say {
  return (text, tone, failure) => say(tone === 'error' && left?.() ? `Your last changes to ${title} were not saved.` : text, tone, failure)
}

/** The failure each of `act`'s verbs reports, so an archive that failed groups with the same failure in Peek and Leaf. */
const FAILURE_OF: Record<string, Failure> = {
  'New team': 'not-created',
  'Add member': 'not-added',
  Join: 'not-joined',
  Leave: 'not-left',
  Archive: 'not-archived',
  Unarchive: 'not-restored',
  Restore: 'not-restored',
  Rename: 'not-renamed',
  Move: 'not-moved',
}

/**
 * Every write the pages make goes through here, but a conversation's (`answerOf`) — the old app's `publish`:
 * a refusal is said with its reason ("<what> rejected — …"), and a success
 * is followed by a re-read of the workspace, so what the page shows next is
 * what the relay holds, never what the UI hoped. Resolves whether it worked,
 * which is what an editable field or a dialog needs to know.
 *
 * ## The re-read is optional, and a reaction is why
 *
 * `refresh` is `loadAll`, and `loadAll` costs **one bridge request per Folder**
 * — 38 of them against production on 2026-09-07, for 34 Folders. That is the
 * right price for a write whose result lives in the fold: a comment, a status,
 * an assignee. It is the wrong price for one whose result does not.
 *
 * **A reaction is not in the fold at all.** `kind:7` carries no `h`, so it is
 * never part of a Folder read and nothing `loadAll` returns can change because
 * somebody reacted. Re-reading the workspace on every click spent 38 requests
 * to learn nothing, against a budget of 300 a minute that is shared with Peek
 * and with every other tab signed in as the same person — which is how a
 * reaction in Ship produced `rate-limited: quota exceeded` in Peek's console.
 *
 * So a caller whose result is not in the fold passes no `refresh` and refreshes
 * whatever actually changed. The reaction surface re-reads its own `kind:7`
 * query, which is one request.
 */
export async function act(
  what: string,
  write: () => Promise<WriteResult>,
  say: Say,
  /** Omitted when nothing in the fold can have changed — see above. */
  refresh?: () => Promise<void>,
  /** The words for a refusal, where the default "<what> rejected — <reason>" is not what the person should read. */
  refused?: (reason: string) => string,
  /** What failed, for the error report (PROD-5): read from `what` when it names one, else a save. */
  failure: Failure = FAILURE_OF[what] ?? 'not-saved',
): Promise<boolean> {
  const result = await write()
  if (!result.ok) {
    /*
      A quota refusal is not a rejection and must not read as one — SHI-12
      established that for reads and the same is true here. "Reaction rejected
      — rate-limited: quota exceeded; retry in 14s" describes a working relay
      declining to answer *right now* as though it had judged the message and
      said no. The relay tells us how long it wants; say that instead.
      A relay that stayed busy through protocol's quiet retries is the same
      wait, with no hint of how long (APP-9). A quota refusal reaches here only
      after the write has waited a little over a minute for it (SHI-69,
      `api/writeWait.ts`), so this is the rare case, not the first answer.
    */
    if (isRateLimited(result.reason) || isRelayBusy(result.reason)) {
      const wait = retryHintMs(result.reason)
      say(wait ? `Too busy right now — try again in ${Math.ceil(wait / 1000)}s.` : 'Too busy right now — try again shortly.', 'error', failure)
      return false
    }
    say(refused ? refused(result.reason) : `${what} rejected — ${result.reason}`, 'error', failure)
    return false
  }
  await refresh?.()
  return true
}

/**
 * A conversation's write — a message, a reply, an edit, a reaction — for the
 * kit's box and cards: `true` once the relay took it and what changed was read
 * again, or the refusal **as it came**, the relay's words or the error's. Ship
 * puts no words of its own round it: the kit says every refusal in
 * `@estiva-app/conversation`'s plain words (`refusalReason`), the same in every
 * app (ONE-4). A busy relay is one of those refusals, so it is not said here.
 */
export async function answerOf(write: () => Promise<WriteResult>, refresh?: () => Promise<void>): Promise<true | string> {
  let result: WriteResult
  try {
    result = await write()
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  if (!result.ok) return result.reason
  // Taken is taken: a re-read that fails after it must not hand the words back to be sent twice.
  await refresh?.().catch(() => {})
  return true
}

/**
 * Delete a message: `true` once the relay took it and the page was read again,
 * or `false` with the refusal said in the same plain reason the box and the
 * cards give, "Not deleted: <reason>." (ONE-4), never the relay's words.
 */
export async function deleteAnswer(write: () => Promise<WriteResult>, say: Say, refresh?: () => Promise<void>): Promise<boolean> {
  const answer = await answerOf(write, refresh)
  if (answer !== true) say(`Not deleted: ${refusalReason(answer)}.`, 'error', 'not-deleted')
  return answer === true
}

/**
 * `act` for a field that says its own refusal (a summary, SUM-4): no toast —
 * the reason is drawn under the field, where your text still is — so this
 * resolves `true`, or the words for why the relay said no, as one sentence.
 */
export async function actInField(what: string, write: () => Promise<WriteResult>, refresh?: () => Promise<void>): Promise<true | string> {
  const sentence = (reason: string) => {
    const text = reason.trim() || 'The relay gave no reason'
    return /[.!?]$/.test(text) ? text : `${text}.`
  }
  let words = ''
  try {
    const ok = await act(what, write, (text) => { words = text }, refresh, sentence)
    // A refusal always comes back with words, even if `act` said none: a field is never held open with nothing shown.
    return ok || words || sentence('')
  } catch (error) {
    // A write that throws is a refusal like any other, said in the field — never a rejection the field cannot show.
    return sentence(error instanceof Error ? error.message : String(error))
  }
}
