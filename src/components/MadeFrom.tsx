import { useEffect, useState } from 'react'
import { Card, SectionHeader } from '@estiva-app/ui'
import { listFiles, type FileFields } from '@estiva-app/interop'
import { loadQuery } from '@/api/foreign'
import { pagesById, quotesOf, titleOrWords, type SignalQuote } from '@/api/useSuggestedSignals'
import { PageLink } from '@/components/PageLink'
import { SignalQuotes } from '@/components/SignalSourceDetails'
import type { FoldedFields } from '@/nostr/files'

const HIGHLIGHT_KIND = 30852
const DOCUMENT_KIND = 30842

/** A To-do an issue was made from, as its page draws it. */
export interface MadeFromTodo {
  d: string
  title: string
  quotes: SignalQuote[]
  page?: { title: string; address: string }
}

const tagOf = (event: { tags: string[][] }, name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]
const setOnRoot = (root: { tags: string[][] }, field: string): string | undefined => root.tags.find((t) => t[0] === 'set' && t[1] === field)?.[2]

/** The ids of the signals an issue lists (§6.14 `lists:<d>` = `true`): the To-dos it was made from. */
export function listedSignals(fields: FoldedFields): string[] {
  return Object.entries(fields)
    .filter(([field, change]) => field.startsWith('lists:') && change.value === 'true')
    .map(([field]) => field.slice('lists:'.length))
    .filter(Boolean)
    .sort()
}

/** The To-dos among `signals` this reader can read, not deleted, with their words and their page. */
export function madeFromOf(signals: readonly FileFields[], pages: readonly FileFields[]): MadeFromTodo[] {
  const pageOf = pagesById(pages)
  const out: MadeFromTodo[] = []
  for (const { root, fields, address } of signals) {
    if (!address.startsWith(`${HIGHLIGHT_KIND}:`) || fields.deleted?.value === 'true') continue
    const quotes = quotesOf(root)
    const page = pageOf.get(tagOf(root, 'o') ?? '')
    out.push({
      d: address.split(':')[2]!,
      title: titleOrWords(fields.title?.value ?? setOnRoot(root, 'title') ?? '', quotes),
      quotes,
      ...(page ? { page: { title: page.fields.title?.value ?? setOnRoot(page.root, 'title') ?? tagOf(page.root, 'title') ?? '', address: page.address } } : {}),
    })
  }
  return out
}

/**
 * The To-do an issue was made from (HIGH-7): an issue made from a To-do a project added lists it (§6.14), and its page
 * shows that To-do's words and the Leaf page they were marked in. Nothing is read, or drawn, for an issue that lists none.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-made-from-a-signal-lists-it-and-the-using-file-keeps-its-answer-beside-its-add.md
 */
export function MadeFrom({ fields }: { fields: FoldedFields }) {
  const ids = listedSignals(fields).join(',')
  const [todos, setTodos] = useState<{ ids: string; todos: MadeFromTodo[] }>()
  useEffect(() => {
    if (!ids) return
    let live = true
    const query = loadQuery()
    listFiles(query, { kinds: [HIGHLIGHT_KIND], '#d': ids.split(',') })
      .then(async (signals) => {
        const pageDs = [...new Set(signals.map((f) => tagOf(f.root, 'o')).filter((d): d is string => !!d))]
        const pages = pageDs.length ? await listFiles(query, { kinds: [DOCUMENT_KIND], '#d': pageDs }) : []
        if (live) setTodos({ ids, todos: madeFromOf(signals, pages) })
      })
      .catch((error: unknown) => console.warn('[made-from] could not read the To-dos', error))
    return () => {
      live = false
    }
  }, [ids])
  const shown = todos?.ids === ids ? todos.todos : []
  if (!shown.length) return null
  return (
    <section className="flex flex-col gap-2" aria-label="Made from">
      <SectionHeader title="Made from" hover="none" className="-mx-2" />
      {shown.map((todo) => (
        <Card key={todo.d} fill="none" className="flex flex-col gap-2 p-3">
          <span className="text-body-1 text-text-primary">{todo.title}</span>
          <SignalQuotes source={{ quotes: todo.quotes }} />
          {todo.page && (
            <span className="text-body-2 text-text-secondary">
              Leaf · <PageLink address={todo.page.address} title={todo.page.title} />
            </span>
          )}
        </Card>
      ))}
    </section>
  )
}
