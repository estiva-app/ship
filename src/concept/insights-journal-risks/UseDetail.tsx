/**
 * CONCEPT, 14 Dec — a signal opened where it is used (a use is its own object, estiva-docs#616; a small core and each
 * app's own properties, estiva-docs#618). The signal is a short head, read-only here; the use's core is one line (who
 * added it, when); then Ship's own properties, Severity and When. Removing the use says "not for this project".
 */
import { useState } from 'react'
import { Button, Link, Property, Select } from '@estiva-app/ui'
import { PanelSection, Quiet } from './PanelParts'
import { SEVERITIES, type Item } from './fixtures'

/** The use view's body, in place of the full detail, when the item carries its use. */
export function UseDetail({ item }: { item: Item }) {
  const use = item.use
  const [severity, setSeverity] = useState<string>(use?.severity ?? '')
  const [when, setWhen] = useState<string>(use?.later ? 'Later' : 'Now')
  if (!use) return null
  const wrong = item.thumbs?.down?.[0]
  const src = item.source
  return (
    <div className="flex flex-col gap-6">
      {/* The signal: what it claims and where it came from. Corrected where it was made, through Open signal. */}
      <div className="flex flex-col gap-2">
        <span className="text-h4 text-text-primary">{item.title}</span>
        {item.summary && <span className="line-clamp-3 text-body-2 text-text-secondary">{item.summary}</span>}
        <Quiet>{`From ${src ? `${src.place} in ${src.app}` : item.team} · marked by ${item.markedBy.name}, ${item.at}`}</Quiet>
        {wrong && <Quiet>{`${wrong.by.name} says it is wrong`}</Quiet>}
        {/* The signal's own conversation stays there; here, one line that opens it (estiva-docs#619). */}
        <Link href="#" variant="quiet">
          {use.signalTalk ? `Discussed on the signal · ${use.signalTalk.count}, newest ${use.signalTalk.newest}` : 'Open signal'}
        </Link>
      </div>
      {/* The use: its core in one line, then Ship's own properties. */}
      <PanelSection title="In this project">
        <div className="flex flex-col gap-2">
          <Property label="Severity">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="Severity" placeholder="Severity" value={severity} onChange={setSeverity} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />
          </Property>
          <Property label="When">
            <Select size="small" fill="wash" className="w-auto self-start" ariaLabel="When" value={when} onChange={setWhen} options={['Now', 'Later'].map((s) => ({ value: s, label: s }))} />
          </Property>
          <Quiet>{`Added by ${use.addedBy.name}, ${use.added}`}</Quiet>
        </div>
        <Button variant="muted" size="small" className="self-start">
          Remove from project
        </Button>
      </PanelSection>
    </div>
  )
}
