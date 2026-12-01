import type { Meta, StoryObj } from '@storybook/react-vite'
import { PROJECT_TABS } from '@/fixtures/projects'
import { ProjectCard } from './ProjectCard'

/** Invented projects and people — nothing here is real data. */
const meta = {
  title: 'Projects/ProjectCard',
  component: ProjectCard,
  args: { project: PROJECT_TABS.active[0], showFolder: true, showStatus: false },
  decorators: [
    (Story) => (
      <div className="w-[300px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProjectCard>

export default meta
type Story = StoryObj<typeof meta>

/** Name and lead's face · team · at its foot the ring and who changed it last, on the Active tab. */
export const Default: Story = {}

/** On All or Archived the foot also says its status. */
export const WithStatus: Story = { args: { showStatus: true } }

/** On a team's own Projects: no team line. */
export const InAFolder: Story = { args: { showFolder: false } }

/** A long name: two lines at most. */
export const LongName: Story = { args: { project: PROJECT_TABS.active[1] } }

/** No issues: an empty ring and "0/0"; no lead: no face. */
export const NoIssuesNoLead: Story = { args: { project: PROJECT_TABS.active[2] } }

/** Archived: the name quieter. */
export const Archived: Story = { args: { project: PROJECT_TABS.archived[0], showStatus: true } }
