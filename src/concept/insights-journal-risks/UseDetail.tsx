/**
 * CONCEPT, 14 Dec — a signal opened where it is used (Miky chose B, estiva-docs#616): the signal is a compact head (what
 * it claims, where it came from, one line if someone says the claim is wrong), and the panel is about this place's use:
 * its status, severity, owner, how it helped here, the other places that use it, and its own history. Correcting the
 * claim happens where the signal was made, through "Open signal".
 */
import { useState } from 'react'
import { Link, Property, Select } from '@estiva-app/ui'
import { PanelSection, Quiet } from './PanelParts'
import { SEVERITIES, type Item } from './fixtures'

const STATUSES = ['Added', 'Later', 'Not for this project'] as const

/** The use view's body, in place of the full detail, when the item carries its use. */
export function UseDetail({ item }: { item: Item }) {
  const use = item.use
  const [status, setStatus] = useState<string>(use?.status ?? 'Added')
  const [severity, setSeverity] = useState<string>(use?.severity ?? '')
  if (!use) return null
  const wrong = item.thumbs?.down?.[0]
  const src = item.source
  return (
    <div className="flex flex-col gap-6">
      {/* The signal: what it claims and where it came from. Read here, corrected where it was made. */}
      <div className="flex flex-col gap-2">
        <span className="text-h4 text-text-primary">{item.title}</span>
        {item.summary && <span className="line-clamp-3 text-body-2 text-text-secondary">{item.summary}</span>}
        <Quiet>{`From ${src ? `${src.place} in ${src.app}` : item.team} · marked by ${item.markedBy.name}, ${item.at}`}</Quiet>
        {wrong && <Quiet>{`${wrong.by.name} says the claim is wrong · ${item.markedBy.bot ? item.decidedBy?.name ?? 'its keeper' : item.markedBy.name} checks it`}</Quiet>}
        <Link href="#" variant="quiet">
          Open signal
        </Link>
      </div>
      {/* This place's use: its own answer and everything it keeps about the signal. */}
      <PanelSection title="In this project">
        <div className="flex flex-col gap-2">
          <Property label="Status">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Status" value={status} onChange={setStatus} options={STATUSES.map((s) => ({ value: s, label: s }))} />
          </Property>
          <Property label="Severity">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Severity" placeholder="Severity" value={severity} onChange={setSeverity} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />
          </Property>
          <Property label="Owner">
            <span className="text-caption text-text-primary">{`${use.owner.name}, who added it ${use.added}`}</span>
          </Property>
          <Property label="Helped here">
            <span className="text-caption text-text-primary">{use.helped === 1 ? 'Once' : `${use.helped} times`}</span>
          </Property>
        </div>
      </PanelSection>
      <PanelSection title="Also used in" count={use.others.length}>
        <div className="flex flex-col gap-1">
          {use.others.map((o) => (
            <span key={o.place} className="flex items-center justify-between gap-3">
              <Link href="#" variant="quiet">
                {o.place}
              </Link>
              <Quiet>{`${o.app} · ${o.status}`}</Quiet>
            </span>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="History">
        <div className="flex flex-col gap-1">
          {use.history.map((h) => (
            <Quiet key={h.what}>{`${h.by} ${h.what} · ${h.ago}`}</Quiet>
          ))}
        </div>
      </PanelSection>
    </div>
  )
}
