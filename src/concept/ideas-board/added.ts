import type { AddedSignal } from '@/api/useAddedSignals'

const H = 3600_000
const NOW = 1_797_300_000_000

const signal = (d: string, word: string, tab: 'insights' | 'risks', title: string, by: string, page: string, hours: number, quote?: string): AddedSignal => ({
  d,
  address: `30852:${by}:${d}`,
  word,
  title,
  tab,
  markedBy: by,
  markedAt: NOW - hours * H,
  addedBy: 'Miky',
  addedAt: NOW - (hours - 1) * H,
  add: `add-${d}`,
  quotes: quote ? [{ start: quote }] : [],
  page: { title: page, address: `30842:a:${page}` },
  team: 'estiva-hq',
  usedBy: [],
})

/** The project's added Insights, Concerns and a Blocker, as their tabs list them today; no Question on Risks any more. */
export const ADDED: AddedSignal[] = [
  signal('in1', 'insight', 'insights', 'Most to-dos parked this month were rough ideas', 'Claude', 'Ideas in Ship', 30, 'lots of Todos now are rough ideas'),
  signal('in2', 'insight', 'insights', 'Shaping starts on the Initiative, then a project is made', 'Katerina', 'Signals', 52, 'you start it on Initiative level and then based on the shaping you create a project'),
  signal('in3', 'insight', 'insights', 'Questions are decided days after they are raised', 'Claude', 'Ideas in Ship', 80),
  signal('rk1', 'blocker', 'risks', 'Ideas need their word on the relay before the tab can ship', 'Claude', 'Ideas in Ship', 6),
  signal('rk2', 'concern', 'risks', 'The board gets noisy when every chat idea is marked', 'Miky', 'Ideas in Ship', 26, 'It will be noisy'),
  signal('rk3', 'concern', 'risks', 'Dragging on a phone is hard', 'Katerina', 'Design', 70),
]
