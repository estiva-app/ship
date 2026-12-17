import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { IconPlus } from '@tabler/icons-react'
import { Button } from '@estiva-app/ui'
import { AppShell } from '@/components/AppShell'
import { IdentityMenu } from '@/components/IdentityMenu'
import { ShipSidebar } from '@/components/ShipSidebar'
import { ACTIVITY, PEOPLE, PROJECT_STATUSES, SIDEBAR_PROJECTS } from '@/fixtures/projects'
import { ACTIVITY_ITEMS, ANA, ISSUES, ISSUE_STATUSES, THREADS, hrefFor } from '@/fixtures/issues'
import { useSideColumn } from '@/pages/sideColumn'
import type { ProjectTab } from '@/router'
import { ProjectView } from '@/views/ProjectView'
import { ProjectJournal } from '@/components/JournalList'
import { JOURNAL_ENTRIES, JOURNAL_PEOPLE } from '@/fixtures/journal'
import { DocumentPage, DocumentsList } from './DocumentsTab'
import { SignalColumn } from './SignalColumn'
import { Important, useSignalsTab } from './SignalsTab'
import { DESCRIPTION } from './description'
import { useConcept } from './state'

/** A project on today's Ship, with the prototype's tabs: Overview, Issues, Signals, Journal, Documents. */
function ProjectStory({ startTab = 'overview', startDoc, startSignals }: { startTab?: ProjectTab; startDoc?: string; startSignals?: boolean }) {
  const [tab, setTab] = useState<ProjectTab>(startTab)
  const [view, setView] = useState<'table' | 'board'>('table')
  const side = useSideColumn('comments')
  const concept = useConcept(startDoc)
  const [open, setOpen] = useState<string | undefined>()
  const opened = open ? concept.signals.find((s) => s.id === open) : undefined
  const page = tab === 'documents' && !!concept.openDoc
  const signalsTab = useSignalsTab({ concept, ...(open ? { openId: open } : {}), onOpen: setOpen, onBrainstorm: (ids) => (concept.brainstorm(ids), setOpen(undefined), setTab('documents')) })
  return (
    <div className="h-screen">
      <AppShell
        logo="Estiva Ship"
        identity={<IdentityMenu me={ANA} signedIn idBase="https://id.estiva.app" relayUrl="http://localhost:3000" onCopyKey={fn()} onSignOut={fn()} />}
        nav={<ShipSidebar openIssues={18} activeProjects={SIDEBAR_PROJECTS.length} hrefFor={(entry) => `#/${entry}`} current={{ entry: 'projects' }} topics={[]} />}
      >
        <ProjectView
          crumbs={{ projectsHref: '#/projects', title: 'Shaping in Ship' }}
          team={{ id: '7b32200c-e4c0-4216-b79a-8490fc05e0bd', name: 'Estiva HQ' }}
          header={{ title: 'Shaping in Ship', summary: 'Where a project’s ideas get worked out, with Katerina and Claude, before they are issues.', description: DESCRIPTION, descriptionFormat: 'marker', archived: false, onRename: () => true, onSummarize: async () => true, onDescribe: () => true }}
          tab={tab}
          onTab={(t) => (setTab(t), setOpen(undefined))}
          view={view}
          onView={setView}
          issues={ISSUES}
          issueStatuses={ISSUE_STATUSES}
          hrefFor={hrefFor}
          threads={THREADS}
          onStartConversation={fn()}
          onReply={fn()}
          activity={ACTIVITY_ITEMS}
          history={ACTIVITY}
          fields={{ status: 'in_progress', statuses: PROJECT_STATUSES, onStatusChange: fn(), lead: 'ravi', people: PEOPLE, onLeadChange: fn(), done: 1, total: ISSUES.length }}
          menu={{ archive: 'none', onMove: fn(), onCopyLink: fn(), onArchive: fn(), onDelete: fn() }}
          comments={{ ...side.comments, shown: false }}
          overview={side.overview}
          {...(signalsTab.selecting && tab === 'signals' ? {} : { onAddSignal: fn() })}
          entryColumn={opened && !page ? <SignalColumn signal={opened} docs={concept.docs} onClose={() => setOpen(undefined)} onOpenDoc={(id) => (concept.setOpenDoc(id), setOpen(undefined), setTab('documents'))} /> : undefined}
          journal={<ProjectJournal read={{ state: 'ready', entries: JOURNAL_ENTRIES }} onRetry={fn()} nameOf={JOURNAL_PEOPLE.nameOf} pictureOf={JOURNAL_PEOPLE.pictureOf} isNew={() => false} onOpen={fn()} onAnswer={fn()} />}
          concept={{
            blockers: <Important signals={concept.signals} onOpen={setOpen} />,
            signals: signalsTab.body,
            documents: page ? <DocumentPage concept={concept} {...(startSignals === false ? { startSignals } : {})} /> : <DocumentsList concept={concept} />,
            page,
            ...(tab === 'signals' ? { end: signalsTab.end } : {}),
            ...(tab === 'documents' && !page
              ? {
                  end: (
                    <Button variant="primary" leadingIcon={<IconPlus size={16} stroke={1.5} />} onClick={concept.newDoc}>
                      New document
                    </Button>
                  ),
                }
              : {}),
          }}
        />
      </AppShell>
    </div>
  )
}

const meta = {
  title: 'Concept/Project documents',
  parameters: { layout: 'fullscreen' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Overview: the title, the summary, its fields, the description, and the Important signals side by side. */
export const Overview: Story = { name: '1 · Overview, with what is important', render: () => <ProjectStory /> }

/** Signals: all of them. Filter chooses types and whether one is used yet; View shows boxes or a table. Tick some to act. */
export const Signals: Story = { name: '2 · Signals', render: () => <ProjectStory startTab="signals" /> }

/** Documents: the project's pages, written by hand or made by Claude, and what each became. */
export const Documents: Story = { name: '3 · Documents', render: () => <ProjectStory startTab="documents" /> }

/**
 * A document open, the Signals sidebar beside it: drag a signal onto the page, or press it to add it at the end.
 * Search finds signals from anywhere; Add puts one on this project's list. Turn into makes the page an issue or a decision.
 */
export const DocumentOpen: Story = { name: '4 · Write with signals beside the page', render: () => <ProjectStory startTab="documents" startDoc="d1" /> }

/**
 * A page Claude made, from three signals: people edit it, comment and drag more in as on any page. How a person starts
 * one (⌘K on selected signals, the Claude panel) is drawn separately.
 */
export const DocumentByClaude: Story = { name: '5 · A page Claude made', render: () => <ProjectStory startTab="documents" startDoc="d2" /> }

/** A document that became an issue: the page says so at its top, and the issue lists the page as where it came from. */
export const DocumentBecame: Story = { name: '6 · A document that became an issue', render: () => <ProjectStory startTab="documents" startDoc="d3" /> }
