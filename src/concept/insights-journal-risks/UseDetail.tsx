/**
 * CONCEPT, 14 Dec — a signal opened where it is used (a use is its own object, estiva-docs#616; a small core and each
 * app's own properties, estiva-docs#618; each side points to the other's conversation, estiva-docs#619), drawn after
 * Miky's look at the signal's own view in Leaf: the type is the header's chip; Accept and Remove sit together in the
 * header (ItemPanel); who added it and when is History's; Impact says whether it helped here.
 */
import { useState } from 'react'
import { IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { IconButton, Link, Select } from '@estiva-app/ui'
import { HeldUp } from './Evaluation'
import { PanelSection, Quiet } from './PanelParts'
import { SEVERITIES, type Item } from './fixtures'

/** The use view's body, in place of the full detail, when the item carries its use. */
export function UseDetail({ item, accepted, me = 'miky' }: { item: Item; accepted: boolean; me?: string }) {
  const use = item.use
  const [severity, setSeverity] = useState<string>(use?.severity ?? '')
  const [when, setWhen] = useState<string>(use?.later ? 'Later' : 'Now')
  const [mine, setMine] = useState<'up' | 'down'>()
  if (!use) return null
  const wrong = item.thumbs?.down?.[0]
  // Ship's own properties on its use: Severity on a Concern or a Question; When on what is still to do — never on a
  // Decision or an Update, which are already made (Miky, 15 Dec: "Decision should not have When").
  const hasSeverity = item.word === 'Concern' || item.word === 'Question'
  const hasWhen = item.word !== 'Decision' && item.word !== 'Update'
  // Nothing has happened to it here yet: no one rated it, questioned it, replaced it, and no close.
  const unused = !item.heldUp && !item.thumbs?.down?.length && !use.verdict && !(use.helped?.up || use.helped?.down)
  const src = item.source
  const history = accepted && use.addedBy.bot ? [{ by: 'Miky', what: 'accepted it', ago: 'just now' }, ...use.history] : use.history
  return (
    <div className="flex flex-col gap-6">
      {/* The signal: what it claims, then this project's own properties under it, as a project's and an issue's page
          draw theirs under the title (Miky, 15 Dec: no "In this project" section). */}
      <div className="flex flex-col gap-2">
        <span className="text-h4 text-text-primary">{item.title}</span>
        {item.summary && <span className="line-clamp-3 text-body-2 text-text-secondary">{item.summary}</span>}
        {(hasSeverity || hasWhen) && (
          <div className="flex flex-wrap items-center gap-2">
            {hasSeverity && <Select size="small" fill="wash" className="w-auto" ariaLabel="Severity" placeholder="Severity" value={severity} onChange={setSeverity} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />}
            {hasWhen && <Select size="small" fill="wash" className="w-auto" ariaLabel="When" value={when} onChange={setWhen} options={[{ value: 'Now', label: 'Do now' }, { value: 'Later', label: 'Later' }]} />}
          </div>
        )}
        {wrong && <Quiet>{`${wrong.by.name} says it is wrong`}</Quiet>}
        {/* The signal's own conversation stays there; here one line, only when there is one (estiva-docs#619). No "Open
            signal" (Miky, 15 Dec): its Source is the way back. */}
        {use.signalTalk && (
          <Link href="#" variant="quiet">
            {`Discussed on the signal · ${use.signalTalk.count}, newest ${use.signalTalk.newest}`}
          </Link>
        )}
      </div>
      {/* Source (Miky, 14 Dec): one or many, under its own heading as Impact has. */}
      <PanelSection title="Source" count={src ? 1 : 0}>
        <Link href="#" variant="quiet">
          {src ? `${src.place} in ${src.app}` : item.team}
        </Link>
      </PanelSection>
      {/* Impact here: whether it helped, and its life (Miky, 15 Dec): questioned, replaced and why, the close's reading.
          Nothing yet is said plainly: "No use yet", with nothing to rate. */}
      <PanelSection title="Impact">
        {unused ? (
          <Quiet>No use yet</Quiet>
        ) : (
          <>
            {(item.heldUp || item.thumbs?.down?.length) && <HeldUp item={item} me={me} bare />}
            {use.verdict && <Quiet>{use.verdict}</Quiet>}
          </>
        )}
        {!unused && <span className="flex items-center gap-1">
          <IconButton variant="muted" pressed={mine === 'up'} tooltip="It helped" aria-label="It helped" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
            <IconThumbUp size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" pressed={mine === 'down'} tooltip="It did not help" aria-label="It did not help" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
            <IconThumbDown size={16} stroke={1.5} />
          </IconButton>
          <Quiet>{`${(use.helped?.up ?? 0) + (mine === 'up' ? 1 : 0)} · ${(use.helped?.down ?? 0) + (mine === 'down' ? 1 : 0)}`}</Quiet>
        </span>}
      </PanelSection>
      <PanelSection title="History">
        <div className="flex flex-col gap-1">
          {history.map((h) => (
            <Quiet key={h.what}>{`${h.by} ${h.what} · ${h.ago}`}</Quiet>
          ))}
        </div>
      </PanelSection>
    </div>
  )
}
