import { useState, type ReactNode } from 'react'
import { IconArrowBackUp, IconFilter, IconLayoutGrid, IconSparkles, IconStar, IconStarOff, IconTable, IconX } from '@tabler/icons-react'
import { Button, Checkbox, EmptyState, ListTable, ListTableRow, Menu, MenuItem, MenuSection, MenuSeparator, MetaText, SectionHeader, Tabs } from '@estiva-app/ui'
import { JournalWordChip as WordChip } from '@/components/JournalWordChip'
import { SignalCard } from './SignalsSidebar'
import { THIS, isImportant, usedIn, type Signal, type Word } from './model'
import type { Concept } from './state'

/**
 * Concept (Miky, 15 Dec): the Signals tab. All by default; **Filter** chooses the types and whether a signal is used in
 * a document yet, **View** shows them as boxes or a table. Select some and act on them: **Brainstorm with Claude**
 * starts a page from them; mark them important, or remove them (the project stops listing them, and they stay where
 * they were made).
 */
const WORDS: { id: Word; label: string }[] = [
  { id: 'idea', label: 'Ideas' },
  { id: 'insight', label: 'Insights' },
  { id: 'concern', label: 'Concerns' },
  { id: 'question', label: 'Questions' },
  { id: 'blocker', label: 'Blockers' },
]
type Use = 'any' | 'new' | 'used'
type Mode = 'boxes' | 'table'
const icon = (i: ReactNode) => <span className="text-text-secondary">{i}</span>

/** The Signals tab's state: its body, and what its tab row holds at the end (Filter and View, or the selection's actions). */
export function useSignalsTab({ concept, openId, onOpen, onBrainstorm }: { concept: Concept; openId?: string; onOpen: (id: string) => void; onBrainstorm: (ids: string[]) => void }) {
  const { signals, docs } = concept
  const [types, setTypes] = useState<Word[]>([])
  const [use, setUse] = useState<Use>('any')
  const [removed, setRemoved] = useState(false)
  const [mode, setMode] = useState<Mode>('boxes')
  const [picked, setPicked] = useState<string[]>([])

  const shown = signals
    .filter((s) => s.places.includes(THIS) && removed === !!s.removed?.includes(THIS))
    .filter((s) => !types.length || types.includes(s.word))
    .filter((s) => use === 'any' || (use === 'used') === usedIn(docs, s.id).length > 0)
  const pick = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)))
  const done = (f: (ids: string[]) => void) => () => (f(picked), setPicked([]))
  const filters = types.length + (use === 'any' ? 0 : 1) + (removed ? 1 : 0)
  const allImportant = picked.every((id) => signals.find((s) => s.id === id)?.important)

  const end = picked.length ? (
    <>
      <MetaText tone="muted">{`${picked.length} selected`}</MetaText>
      <Button variant="muted" onClick={() => setPicked([])}>
        Clear
      </Button>
      <Menu align="right" trigger={<Button variant="outlined">More</Button>}>
        {allImportant ? (
          <MenuItem label="Not important" leading={icon(<IconStarOff size={16} stroke={1.5} />)} onClick={done((ids) => concept.mark(ids, false))} />
        ) : (
          <MenuItem label="Mark important" description="Shown on Overview" leading={icon(<IconStar size={16} stroke={1.5} />)} onClick={done((ids) => concept.mark(ids, true))} />
        )}
        {removed ? (
          <MenuItem label="Put back" leading={icon(<IconArrowBackUp size={16} stroke={1.5} />)} onClick={done(concept.putBack)} />
        ) : (
          <MenuItem label="Remove from this project" description="It stays where it was made" leading={icon(<IconX size={16} stroke={1.5} />)} onClick={done(concept.remove)} />
        )}
      </Menu>
      <Button variant="primary" leadingIcon={<IconSparkles size={16} stroke={1.5} />} onClick={done(onBrainstorm)}>
        Brainstorm with Claude
      </Button>
    </>
  ) : (
    <>
      <Menu
        align="right"
        trigger={
          <Button variant="outlined" leadingIcon={<IconFilter size={16} stroke={1.5} />}>
            {filters ? `Filter · ${filters}` : 'Filter'}
          </Button>
        }
      >
        <MenuSection label="Type">
          {WORDS.map((w) => (
            <MenuItem key={w.id} label={w.label} selected={types.includes(w.id)} onClick={() => setTypes((t) => (t.includes(w.id) ? t.filter((x) => x !== w.id) : [...t, w.id]))} />
          ))}
        </MenuSection>
        <MenuSection label="In a document">
          <MenuItem label="Any" selected={use === 'any'} onClick={() => setUse('any')} />
          <MenuItem label="Not used yet" selected={use === 'new'} onClick={() => setUse('new')} />
          <MenuItem label="Used" selected={use === 'used'} onClick={() => setUse('used')} />
        </MenuSection>
        <MenuSeparator />
        <MenuItem label="Removed signals" selected={removed} onClick={() => setRemoved(!removed)} />
      </Menu>
      <Tabs
        aria-label="View"
        size="small"
        tabs={[
          { id: 'boxes', label: 'Boxes', icon: <IconLayoutGrid size={16} stroke={1.5} /> },
          { id: 'table', label: 'Table', icon: <IconTable size={16} stroke={1.5} /> },
        ]}
        active={mode}
        onChange={setMode}
      />
    </>
  )

  const check = (s: Signal) => <Checkbox checked={picked.includes(s.id)} onChange={(on) => pick(s.id, on)} aria-label={`Select ${s.title}`} />
  const usedLine = (s: Signal) => usedIn(docs, s.id).map((d) => d.title).join(', ')

  const body = !shown.length ? (
    <EmptyState scope="section" message={removed ? 'Nothing removed.' : 'No signal matches the filter.'} />
  ) : mode === 'table' ? (
    <ListTable aria-label="Signals" nameLabel="Signal" columns={[{ label: 'Type', width: 'small' }, { label: 'By', width: 'small' }, { label: 'Where', width: 'large', keep: 'low' }, { label: 'Used in', width: 'medium', keep: 'low' }]} end>
      {shown.map((s) => (
        <ListTableRow key={s.id} href={`#signal-${s.id}`} onClick={(e) => (e.preventDefault(), onOpen(s.id))} label={s.title} cells={[<WordChip key="w" word={s.word} />, s.by, s.where, usedLine(s) || '—']} end={check(s)} />
      ))}
    </ListTable>
  ) : (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
      {shown.map((s) => (
        <div key={s.id} className="flex flex-col gap-1">
          <SignalCard signal={s} selected={openId === s.id || picked.includes(s.id)} onPress={() => onOpen(s.id)} end={check(s)} />
          {usedLine(s) && <MetaText tone="muted">{`Used in ${usedLine(s)}`}</MetaText>}
        </div>
      ))}
    </div>
  )

  return { end, body, selecting: picked.length > 0 }
}

/** Overview's Important signals, side by side: every Blocker, and anything marked important, such as a number to keep in sight. */
export function Important({ signals, onOpen }: { signals: Signal[]; onOpen: (id: string) => void }) {
  const important = signals.filter((s) => isImportant(s) && s.places.includes(THIS) && !s.removed?.includes(THIS))
  if (!important.length) return null
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader title="Important" count={important.length} hover="none" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
        {important.map((s) => (
          <SignalCard key={s.id} signal={s} onPress={() => onOpen(s.id)} />
        ))}
      </div>
    </section>
  )
}
