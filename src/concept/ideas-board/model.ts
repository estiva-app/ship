/**
 * The Ideas board's data, for the prototype only: signals a place took up (an Idea, a Question, a To-do), and the
 * stacks a person makes of them. Nothing here is on the wire yet; the shape is what the brief will propose.
 */

export type Word = 'idea' | 'question' | 'todo'

/** One signal on the board: what was marked, by whom, where. */
export interface Item {
  id: string
  word: Word
  title: string
  quote?: string
  by: string
  where: string
  /** Woke up from Sleep on it, because something new mentioned it. */
  cameBack?: string
}

/**
 * A stack: ideas dropped onto each other. A question stack holds the answers to its Question and ends in a Decision;
 * a scope stack holds the parts of one area and ends in an issue (or, on an Initiative, a project).
 */
export interface Stack {
  id: string
  kind: 'question' | 'scope'
  title: string
  /** The Question signal the stack is titled by, when it came from one. */
  question?: string
  items: string[]
  chosen: string[]
  decided?: { by: string }
}

/** What a scope stack became: the issue or project now holds its ideas. */
export interface Made {
  id: string
  what: 'issue' | 'project'
  ref?: string
  title: string
  from: number
}

export type Cell = { kind: 'item'; id: string } | { kind: 'stack'; id: string } | { kind: 'made'; id: string }

export type Zone = 'triage' | 'sleep' | 'grid' | 'notDoing'

export interface Board {
  items: Record<string, Item>
  stacks: Record<string, Stack>
  made: Record<string, Made>
  /** To-dos dropped onto an idea: the work that idea needs. */
  todos: Record<string, string[]>
  zones: Record<Zone, Cell[]>
}

const item = (id: string, word: Word, title: string, by: string, where: string, extra: Partial<Item> = {}): Item => ({ id, word, title, by, where, ...extra })

const byId = <T extends { id: string }>(list: T[]): Record<string, T> => Object.fromEntries(list.map((x) => [x.id, x]))
const cells = (kind: Cell['kind'], ...ids: string[]): Cell[] => ids.map((id) => ({ kind, id }) as Cell)

/** "Ideas in Ship": this project's own shaping, as it went in the session of 15 December. */
export const PROJECT_BOARD: Board = {
  items: byId([
    item('t1', 'idea', 'Ideas from a call land in Triage', 'Katerina', 'Peek · Design', { quote: 'whatever we say on a call should end up here' }),
    item('t2', 'question', 'Can a stack hold another stack?', 'Miky', 'Leaf · Ideas in Ship'),
    item('t3', 'todo', 'Draw the board on a phone', 'Claude', 'Ship'),
    item('t4', 'idea', 'Show who marked an idea', 'Katerina', 'Leaf · Ideas in Ship', { cameBack: 'Came up again in Peek · 2d ago' }),
    item('s1', 'idea', 'Vote on ideas', 'Katerina', 'Peek · Design'),
    item('s2', 'idea', 'Ideas from customers’ email', 'Miky', 'Peek · Miky'),
    item('q1', 'question', 'Where does the board live?', 'Miky', 'Leaf · Ideas in Ship'),
    item('a1', 'idea', 'On each project', 'Claude', 'Ship'),
    item('a2', 'idea', 'On the Initiative', 'Miky', 'Peek · Product'),
    item('a3', 'idea', 'On the team', 'Claude', 'Ship'),
    item('b1', 'idea', 'Drop a box on another to stack them', 'Miky', 'Leaf · Ideas in Ship', { quote: 'drag & drop on other box and you create stack' }),
    item('b2', 'idea', 'Name a stack as a question or a scope', 'Miky', 'Leaf · Ideas in Ship'),
    item('b3', 'todo', 'Pull a box back out of its stack', 'Claude', 'Ship'),
    item('b4', 'todo', 'Show where a box lands', 'Claude', 'Ship'),
    item('q2', 'question', 'What is the new type called?', 'Miky', 'Leaf · Ideas in Ship'),
    item('c1', 'idea', 'Idea', 'Claude', 'Ship'),
    item('c2', 'idea', 'Concept', 'Miky', 'Leaf · Ideas in Ship'),
    item('c3', 'idea', 'Proposal', 'Claude', 'Ship'),
    item('g1', 'idea', 'Grid order is the order to tackle', 'Claude', 'Ship'),
    item('r1', 'idea', 'Risks keeps Concerns and Blockers', 'Miky', 'Leaf · Ideas in Ship', { quote: 'Questions are on Risks and I don’t think it really fits there' }),
    item('r2', 'todo', 'Move open questions to Ideas', 'Claude', 'Ship'),
    item('n1', 'idea', 'A free canvas', 'Miky', 'Leaf · Ideas in Ship', { quote: 'That’s too free' }),
    item('n2', 'idea', 'A tab called Shaping', 'Miky', 'Leaf · Ideas in Ship'),
  ]),
  stacks: byId<Stack>([
    { id: 'S1', kind: 'question', title: 'Where does the board live?', question: 'q1', items: ['a1', 'a2', 'a3'], chosen: ['a1', 'a2'], decided: { by: 'Miky' } },
    { id: 'S2', kind: 'scope', title: 'Stacks', items: ['b1', 'b2', 'b3'], chosen: [] },
    { id: 'S3', kind: 'question', title: 'What is the new type called?', question: 'q2', items: ['c1', 'c2', 'c3'], chosen: [] },
    { id: 'S4', kind: 'scope', title: 'Questions leave Risks', items: ['r1', 'r2'], chosen: [] },
  ]),
  made: byId<Made>([{ id: 'M1', what: 'issue', ref: 'IDE-1', title: 'An Ideas tab on a project', from: 4 }]),
  todos: { b1: ['b4'] },
  zones: {
    triage: cells('item', 't1', 't2', 't3', 't4'),
    sleep: cells('item', 's1', 's2'),
    grid: [{ kind: 'made', id: 'M1' }, { kind: 'stack', id: 'S1' }, { kind: 'stack', id: 'S2' }, { kind: 'stack', id: 'S3' }, { kind: 'item', id: 'g1' }, { kind: 'stack', id: 'S4' }],
    notDoing: cells('item', 'n1', 'n2'),
  },
}

/** The same project with nothing sorted yet: everything marked waits in Triage, to try stacking from scratch. */
export const PROJECT_UNSORTED: Board = {
  ...PROJECT_BOARD,
  stacks: {},
  made: {},
  todos: {},
  zones: {
    triage: cells('item', 'q1', 'a1', 'a2', 'b1', 'b2', 'b3', 't1', 'a3', 'r1', 'r2', 'g1', 't3'),
    sleep: cells('item', 's1'),
    grid: [],
    notDoing: [],
  },
}

/** The "Signals" Initiative: shaping above its projects, where a scope stack becomes a project. */
export const INITIATIVE_BOARD: Board = {
  items: byId([
    item('i1', 'idea', 'Bring Insights to Initiatives', 'Katerina', 'Peek · Product'),
    item('i2', 'question', 'Who sees a signal on a private team?', 'Miky', 'Leaf · Signals'),
    item('i3', 'todo', 'List what each app already shows', 'Claude', 'Ship'),
    item('i4', 'idea', 'A weekly digest of new signals', 'Miky', 'Peek · Miky'),
    item('w1', 'question', 'What does an Initiative show of its projects?', 'Miky', 'Leaf · Signals'),
    item('w2', 'idea', 'Each project as one card', 'Claude', 'Ship'),
    item('w3', 'idea', 'Everything rolled up', 'Claude', 'Ship'),
    item('w4', 'idea', 'Its own, with a switch to see by project', 'Miky', 'Leaf · Signals', { quote: 'The default should be probably Initiative only' }),
    item('x1', 'idea', 'Every signal type on an Initiative', 'Katerina', 'Peek · Product', { quote: 'we need to bring all the Signals to Initiative as well' }),
    item('x2', 'idea', 'An Initiative’s Journal', 'Miky', 'Peek · Product'),
    item('x3', 'todo', 'Add tabs to the Initiative page', 'Claude', 'Ship'),
    item('y1', 'idea', 'Signals from support tickets', 'Miky', 'Peek · Miky'),
  ]),
  stacks: byId<Stack>([
    { id: 'IS1', kind: 'question', title: 'What does an Initiative show of its projects?', question: 'w1', items: ['w2', 'w3', 'w4'], chosen: ['w4'], decided: { by: 'Miky' } },
    { id: 'IS2', kind: 'scope', title: 'Signals on Initiatives', items: ['x1', 'x2', 'x3'], chosen: [] },
  ]),
  made: byId<Made>([{ id: 'IM1', what: 'project', title: 'Ideas in Ship', from: 6 }]),
  todos: {},
  zones: {
    triage: cells('item', 'i1', 'i2', 'i3'),
    sleep: cells('item', 'y1'),
    grid: [{ kind: 'made', id: 'IM1' }, { kind: 'stack', id: 'IS1' }, { kind: 'stack', id: 'IS2' }, { kind: 'item', id: 'i4' }],
    notDoing: [],
  },
}

/** The Initiative's projects, each with what its own board holds, for the switch to By project. */
export const INITIATIVE_PROJECTS: { title: string; board: Board }[] = [
  { title: 'Ideas in Ship', board: PROJECT_BOARD },
  {
    title: 'Signals in a Leaf document',
    board: {
      items: byId([
        item('l1', 'idea', 'Mark a whole block, not a sentence', 'Katerina', 'Leaf · Design'),
        item('l2', 'question', 'Does a signal follow its block when it moves?', 'Miky', 'Leaf · Signals'),
        item('l3', 'idea', 'It follows', 'Claude', 'Ship'),
        item('l4', 'idea', 'It stays where it was marked', 'Claude', 'Ship'),
        item('l5', 'todo', 'Keep the quote when the block is deleted', 'Claude', 'Ship'),
      ]),
      stacks: byId<Stack>([{ id: 'LS1', kind: 'question', title: 'Does a signal follow its block when it moves?', question: 'l2', items: ['l3', 'l4'], chosen: [] }]),
      made: {},
      todos: {},
      zones: { triage: cells('item', 'l5'), sleep: [], grid: [{ kind: 'stack', id: 'LS1' }, { kind: 'item', id: 'l1' }], notDoing: [] },
    },
  },
]
