/**
 * CONCEPT, 14 Dec — a signal opened where it is used (a use is its own object, estiva-docs#616; a small core and each
 * app's own properties, estiva-docs#618; each side points to the other's conversation, estiva-docs#619), drawn after
 * Miky's look at the signal's own view in Leaf: the type is the header's chip; Accept and Remove sit together in the
 * header (ItemPanel); who added it and when is History's; Impact says whether it helped here.
 */
import { useState } from 'react'
import { IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { IconButton, Link, Property, Select } from '@estiva-app/ui'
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
  const src = item.source
  const history = accepted && use.addedBy.bot ? [{ by: 'Miky', what: 'accepted it', ago: 'just now' }, ...use.history] : use.history
  return (
    <div className="flex flex-col gap-6">
      {/* The signal: what it claims and where it came from. Corrected where it was made, through the link. */}
      <div className="flex flex-col gap-2">
        <span className="text-h4 text-text-primary">{item.title}</span>
        {item.summary && <span className="line-clamp-3 text-body-2 text-text-secondary">{item.summary}</span>}
        {wrong && <Quiet>{`${wrong.by.name} says it is wrong`}</Quiet>}
        {/* The signal's own conversation stays there; here, one line that opens it (estiva-docs#619). */}
        <Link href="#" variant="quiet">
          {use.signalTalk ? `Discussed on the signal · ${use.signalTalk.count}, newest ${use.signalTalk.newest}` : 'Open signal'}
        </Link>
      </div>
      {/* Source (Miky, 14 Dec): one or many, under its own heading as Impact has. */}
      <PanelSection title="Source" count={src ? 1 : 0}>
        <Link href="#" variant="quiet">
          {src ? `${src.place} in ${src.app}` : item.team}
        </Link>
      </PanelSection>
      {/* Ship's own properties on its use. */}
      <PanelSection title="In this project">
        <div className="flex flex-col gap-2">
          <Property label="Severity">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Severity" placeholder="Severity" value={severity} onChange={setSeverity} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />
          </Property>
          <Property label="When">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="When" value={when} onChange={setWhen} options={['Now', 'Later'].map((s) => ({ value: s, label: s }))} />
          </Property>
        </div>
      </PanelSection>
      {/* Impact here: what the dreaming loop found at the close, and whether it helped. */}
      <PanelSection title="Impact">
        {/* Its life here (Miky, 15 Dec: redraw it): too early, questioned, replaced and why, then the close's reading. */}
        {item.heldUp || item.helps || item.thumbs ? <HeldUp item={item} me={me} bare /> : <Quiet>{use.verdict ?? 'Still open'}</Quiet>}
        <span className="flex items-center gap-1">
          <IconButton variant="muted" pressed={mine === 'up'} tooltip="It helped" aria-label="It helped" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
            <IconThumbUp size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" pressed={mine === 'down'} tooltip="It did not help" aria-label="It did not help" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
            <IconThumbDown size={16} stroke={1.5} />
          </IconButton>
          <Quiet>{`${(use.helped?.up ?? 0) + (mine === 'up' ? 1 : 0)} · ${(use.helped?.down ?? 0) + (mine === 'down' ? 1 : 0)}`}</Quiet>
        </span>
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
