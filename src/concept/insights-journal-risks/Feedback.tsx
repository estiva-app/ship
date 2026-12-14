/**
 * CONCEPT, 8 Dec — who keeps a highlight true, and thumbs on what an AI wrote. Two of Miky's answers that day, both
 * accepted on the Journal after the knowledge-playbook comparison:
 * - "Whoever accepted a highlight keeps it true; when they are gone or silent, it goes to whoever used it last."
 * - "A highlight made by AI has an easy way to mark it wrong or bad, such as thumbs up and down."
 * Thumbs only once it is in: while it is Proposed, Add and ✕ already say right or wrong.
 */
import { useState } from 'react'
import { IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { Button, Form, IconButton, Property, Select, TextInput } from '@estiva-app/ui'
import { HighlightNotice, Quiet } from './PanelParts'
import { PEOPLE, type Item, type Person } from './fixtures'

/** Who keeps it true: whoever it was handed on or fell to, else whoever added it. Nobody while it is Proposed. */
export function keeperOf(item: Item): Person | undefined {
  if (item.status === 'proposed' || item.status === 'rejected') return undefined
  return item.keptBy?.person ?? item.acceptedBy ?? item.decidedBy
}

/** Written by an AI (a model, a loop, a tool on the protocol): what thumbs are for. */
export const byAI = (item: Item) => !!item.markedBy.bot

/** The keeper as a Details row: the people picker hands it on; why it is theirs, when it was not who added it. */
export function KeptBy({ item, me = 'miky' }: { item: Item; me?: string }) {
  const keeper = keeperOf(item)
  const [key, setKey] = useState(keeper?.key)
  if (!keeper) return null
  const people = PEOPLE.filter((p) => !p.bot).map((p) => ({ value: p.key, label: p.key === me ? `${p.name} (you)` : p.name }))
  const handed = key !== keeper.key
  return (
    <Property label="Kept by" className="items-start">
      <span className="flex min-w-0 flex-col gap-1">
        <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Kept by" value={key ?? ''} onChange={setKey} options={people} />
        {handed ? <Quiet>Handed on: they hear when it needs checking</Quiet> : item.keptBy && <Quiet>{item.keptBy.why}</Quiet>}
      </span>
    </Property>
  )
}

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

/**
 * What helped, said where it shows (Miky, 10 Dec: "see which criteria help", option C with A as its reason): the app
 * acts on it, reading it first, as usual or last, and the row says why. No score, no ranking page.
 */
export function ForAgents({ item }: { item: Item }) {
  const h = item.helps
  const keeper = keeperOf(item)
  if (!h || !keeper) return null
  const wrong = h.wrong === 0 ? 'never found wrong' : `found wrong ${times(h.wrong)}`
  const [how, why] =
    h.wrong >= 3 || h.wrong > h.helped
      ? [`Read last until ${keeper.name} checks it`, `found wrong ${times(h.wrong)}, helped ${times(h.helped)}`]
      : h.helped >= 10 && h.wrong === 0
        ? ['Read first', `helped ${times(h.helped)}, ${wrong}`]
        : ['Read as usual', `helped ${times(h.helped)}, ${wrong}`]
  return (
    <Property label="For agents" className="items-start">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-caption text-text-primary">{how}</span>
        <Quiet>{`It ${why}`}</Quiet>
      </span>
    </Property>
  )
}

/**
 * Right or wrong, on the byline's row. Down asks what is wrong, in a word or not at all, and says who hears: the keeper,
 * and the tool that wrote it. Both can be taken back.
 */
export function Thumbs({ item, me = 'miky' }: { item: Item; me?: string }) {
  const [mine, setMine] = useState<'up' | 'down'>()
  const [asking, setAsking] = useState(false)
  const [what, setWhat] = useState('')
  const keeper = keeperOf(item)
  if (!byAI(item) || !keeper) return null
  const send = () => {
    setMine('down')
    setAsking(false)
  }
  const up = () => {
    setAsking(false)
    setMine(mine === 'up' ? undefined : 'up')
  }
  const down = () => (mine === 'down' ? setMine(undefined) : setAsking(!asking))
  const hears = keeper.key === me ? item.markedBy.name : `${keeper.name}, who keeps it, and ${item.markedBy.name}`
  return (
    <span className="flex flex-col gap-2">
      <span className="flex items-center gap-1">
        <IconButton variant="muted" pressed={mine === 'up'} tooltip="Right" aria-label="Right" onClick={up}>
          <IconThumbUp size={16} stroke={1.5} />
        </IconButton>
        <IconButton variant="muted" pressed={mine === 'down' || asking} tooltip="Wrong" aria-label="Wrong" onClick={down}>
          <IconThumbDown size={16} stroke={1.5} />
        </IconButton>
        {mine === 'down' && <Quiet>{`Told ${hears}`}</Quiet>}
      </span>
      {asking && (
        <Form onSubmit={send} layout="free" className="flex flex-col gap-2">
          <TextInput placeholder="What’s wrong? (optional)" value={what} onChange={(e) => setWhat(e.target.value)} aria-label="What’s wrong" />
          <span className="flex items-center justify-end gap-2">
            <Button variant="muted" size="small" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="small" type="submit">
              Send
            </Button>
          </span>
        </Form>
      )}
    </span>
  )
}

/**
 * Someone found it wrong: their words, to the keeper, with the two answers that close it (it is outdated, or it is
 * right after all). Anyone else sees one quiet line saying who said so and who keeps it.
 */
export function FoundWrong({ item, me = 'miky' }: { item: Item; me?: string }) {
  const [answer, setAnswer] = useState<'outdated' | 'right'>()
  const down = item.thumbs?.down?.[0]
  const keeper = keeperOf(item)
  // Once replaced, its thumbs are history: How it held up says them.
  if (!down || !keeper || item.status === 'superseded') return null
  if (keeper.key !== me) return <Quiet>{`${down.by.name} said it’s wrong · ${keeper.name} keeps it`}</Quiet>
  if (answer)
    return (
      <span className="flex items-center justify-between gap-3">
        <Quiet>{answer === 'outdated' ? `Marked Outdated · ${down.by.name} and ${item.markedBy.name} hear it` : `Kept as it is · ${down.by.name} hears it`}</Quiet>
        <Button variant="muted" size="small" onClick={() => setAnswer(undefined)}>
          Undo
        </Button>
      </span>
    )
  return (
    <HighlightNotice
      icon={<IconThumbDown size={16} stroke={1.5} />}
      title={`${down.by.name} says it’s wrong`}
    >
      {down.what && <span className="text-body-2 text-text-secondary">{`“${down.what}”`}</span>}
      <span className="text-caption text-text-muted">{`${down.ago} ago · you keep it`}</span>
      {/* Under the words, not beside them: the words are the point, and the panel is narrow. */}
      <span className="flex items-center gap-2 pt-2">
        <Button variant="outlined" size="small" onClick={() => setAnswer('outdated')}>
          Mark Outdated
        </Button>
        <Button variant="muted" size="small" onClick={() => setAnswer('right')}>
          It’s right
        </Button>
      </span>
    </HighlightNotice>
  )
}
