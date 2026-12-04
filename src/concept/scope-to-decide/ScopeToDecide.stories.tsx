import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { AppShell } from "@/components/AppShell";
import { IdentityMenu } from "@/components/IdentityMenu";
import { ShipSidebar } from "@/components/ShipSidebar";
import { ThreadListView } from "@/components/conversations/ThreadList";
import { ProjectView } from "@/views/ProjectView";
import { useSideColumn } from "@/pages/sideColumn";
import type { ProjectTab } from "@/router";
import { ACTIVITY, PEOPLE, PROJECT_STATUSES } from "@/fixtures/projects";
import { ACTIVITY_ITEMS, ISSUE_STATUSES, hrefFor } from "@/fixtures/issues";
import type { IssuesTableRow } from "@/components/IssuesTable";
import {
  NotPlacedPanel,
  ScopeLists,
  ScopePanel,
  type Answer,
  type ConversationFrame,
  type ScopeLayout,
  type ScopeRead,
} from "./Scope";
import {
  ATO_ISSUES,
  CLAUDE,
  ELSEWHERE,
  MIKY,
  SECONDS_NOW,
  THIS_PROJECT,
  TODOS,
  projectLabel,
  type Place,
  type Todo,
} from "./fixtures";

/*
  Scope to decide, Later and Not doing, drawn on Ship's Issues tab as it ships (origin/main 26e6619): the frame is the
  app's AppShell, ShipSidebar and ProjectView, fed the project "A To-do becomes an issue" as it stood on 3 December
  with the lines parked while it was built. Changed on main for this: ProjectView takes what stands under the issues
  (`scope`). Everything a person can press works in the story; nothing reaches the relay.
*/

const TEAM = { id: "05bebd5b-b699-4bd4-af50-f5377df0fd67", name: "Estiva HQ" };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-screen">
      <AppShell
        logo="Estiva Ship"
        identity={
          <IdentityMenu
            me={{ name: MIKY.name }}
            signedIn
            idBase="https://id.estiva.app"
            relayUrl="http://localhost:3000"
            onCopyKey={fn()}
            onSignOut={fn()}
          />
        }
        nav={
          <ShipSidebar
            openIssues={12}
            activeProjects={4}
            hrefFor={(entry) => `#/${entry}`}
            current={{ entry: "projects" }}
            topics={[]}
          />
        }
      >
        {children}
      </AppShell>
    </div>
  );
}

const conversation: ConversationFrame = (frame) => (
  <ThreadListView
    threads={[]}
    onStart={fn()}
    onReply={fn()}
    frame={frame}
    className="min-h-0 flex-1"
  />
);

/** A project's key, for the issue a To-do becomes there. */
const KEYS: Record<string, string> = {
  ato: "ATO",
  scope: "SCO",
  transform: "TRA",
  insights: "INS",
  grants: "GRA",
};

/** How a press moves a To-do: to its list, an issue, or back; each signed as Miky, now. */
function answered(todo: Todo, answer: Answer, issues: IssuesTableRow[]): Todo {
  const now = { by: MIKY.key, byAt: SECONDS_NOW };
  if (answer.to === "new-project") {
    // A follow-up project, Planned, in this team, with the To-do as its first issue.
    const key =
      answer.name
        .split(/\s+/)
        .map((w) => w[0] ?? "")
        .join("")
        .toUpperCase()
        .slice(0, 4) || "NEW";
    return {
      ...todo,
      ...now,
      place: "issue",
      was: todo.place,
      issue: { ref: `${key}-1`, project: answer.name },
    };
  }
  if (answer.to === "issue") {
    const n = answer.project === THIS_PROJECT.value ? issues.length + 1 : 2;
    return {
      ...todo,
      ...now,
      place: "issue",
      was: todo.place,
      issue: {
        ref: `${KEYS[answer.project] ?? "NEW"}-${n}`,
        project: answer.project,
      },
    };
  }
  if (answer.to === "back") {
    // Out of an issue, it is the To-do it was (§6.15): Later stays Later. Out of Later or Not doing, it waits again.
    const { issue: _issue, was, ...rest } = todo;
    return {
      ...rest,
      ...now,
      place: todo.place === "issue" ? (was ?? "decide") : "decide",
    };
  }
  return { ...todo, ...now, place: answer.to as Place };
}

interface Case {
  /** The To-dos as the story opens. */
  todos?: Todo[];
  read?: ScopeRead;
  open?: string;
  /** A link Ship cannot place: about another project, or not readable at all. */
  notPlaced?: "elsewhere" | "unknown";
  view?: "table" | "board";
  /** A. one list (today) · B. grouped by Claude's pick · C. a board by Claude's pick. */
  layout?: ScopeLayout;
}

/** The page: Issues tab, the To-dos under the issues, one opened beside them. Every answer works. */
function ScopePage({
  todos: start = TODOS,
  read = "ready",
  open,
  notPlaced,
  view: startView = "table",
  layout = "list",
}: Case) {
  const [tab, setTab] = useState<ProjectTab>("issues");
  const [view, setView] = useState(startView);
  const [todos, setTodos] = useState(start);
  const [issues, setIssues] = useState(ATO_ISSUES);
  const [openId, setOpenId] = useState(open);
  const [lost, setLost] = useState(notPlaced);
  const side = useSideColumn("comments");
  const opened = todos.find((t) => t.id === openId);

  const onAnswer = (id: string, answer: Answer) => {
    const todo = todos.find((t) => t.id === id);
    if (!todo) return;
    const next = answered(todo, answer, issues);
    setTodos((all) => all.map((t) => (t.id === id ? next : t)));
    // Made an issue here, it is in the list above at once; turned back, it leaves it.
    if (next.place === "issue" && next.issue?.project === THIS_PROJECT.value)
      setIssues((all) => [
        {
          addr: `30851:miky:${id}`,
          id,
          ref: next.issue!.ref,
          project: { title: THIS_PROJECT.label, href: "#/project/ato" },
          title: todo.title,
          status: "todo",
          openedBy: { name: CLAUDE.name, bot: true },
          at: SECONDS_NOW,
        },
        ...all,
      ]);
    if (todo.place === "issue")
      setIssues((all) => all.filter((i) => i.id !== id));
  };

  const column = lost ? (
    <NotPlacedPanel
      {...(lost === "elsewhere"
        ? { todo: ELSEWHERE, project: projectLabel("transform") }
        : {})}
      onClose={() => setLost(undefined)}
      conversation={conversation}
    />
  ) : opened ? (
    <ScopePanel
      key={opened.id}
      todo={opened}
      onAnswer={(answer) => onAnswer(opened.id, answer)}
      onClose={() => setOpenId(undefined)}
      conversation={conversation}
    />
  ) : undefined;

  return (
    <Shell>
      <ProjectView
        onAddIssue={fn()}
        crumbs={{ projectsHref: "#/projects", title: THIS_PROJECT.label }}
        team={TEAM}
        header={{
          title: THIS_PROJECT.label,
          description: "",
          descriptionFormat: "marker",
          archived: false,
          onRename: () => true,
          onDescribe: () => true,
        }}
        tab={tab}
        onTab={setTab}
        view={view}
        onView={setView}
        issues={issues}
        issueStatuses={ISSUE_STATUSES}
        hrefFor={hrefFor}
        related={{ files: [], inside: {}, counts: {} }}
        topics={null}
        threads={[]}
        onStartConversation={fn()}
        onReply={fn()}
        activity={ACTIVITY_ITEMS}
        history={ACTIVITY}
        fields={{
          status: "in_progress",
          statuses: PROJECT_STATUSES,
          onStatusChange: fn(),
          lead: "miky",
          people: PEOPLE,
          onLeadChange: fn(),
          done: issues.filter((i) => i.status === "done").length,
          total: issues.length,
        }}
        menu={{
          archive: "none",
          onMove: fn(),
          onCopyLink: fn(),
          onArchive: fn(),
          onDelete: fn(),
        }}
        comments={{ ...side.comments, shown: false }}
        overview={side.overview}
        journal={null}
        scope={
          <ScopeLists
            todos={todos}
            read={read}
            layout={layout}
            {...(openId ? { openId } : {})}
            onOpen={(id) => (
              setLost(undefined),
              setOpenId(id === openId ? undefined : id)
            )}
            onAnswer={onAnswer}
            onRetry={fn()}
          />
        }
        {...(column ? { entryColumn: column } : {})}
      />
    </Shell>
  );
}

const meta = {
  title: "Prototype/Scope to decide",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const at = (place: Place, ...ids: string[]) =>
  TODOS.map((t) =>
    ids.includes(t.id)
      ? { ...t, place, by: MIKY.key, byAt: SECONDS_NOW - 600 }
      : t,
  );

/** The Issues tab with nothing open: the issues, then Scope to decide (Claude's pick under each line), Later and Not doing folded. */
export const IssuesTab: Story = {
  name: "1. Issues tab",
  render: () => <ScopePage />,
};

/** B, to compare with 1: the waiting lines grouped by Claude's pick, the move as the group's heading, Accept all per group. */
export const IssuesTabGrouped: Story = {
  name: "1B. Grouped by Claude’s pick",
  render: () => <ScopePage layout="grouped" />,
};

/** C, to compare with 1: a board by Claude's pick. Accept all per column; drag a card to another column to answer otherwise. */
export const IssuesTabBoard: Story = {
  name: "1C. A board by Claude’s pick",
  render: () => <ScopePage layout="board" />,
};

/** C with a line opened beside: the board's five columns share what the panel leaves, and scroll sideways. */
export const BoardLineOpened: Story = {
  name: "1C. A board, a line opened",
  render: () => <ScopePage layout="board" open="t-icon" />,
};

/** A line opened beside the list (Miky, 18 Nov: "clickable so in right sidebar you can see details"): what was seen, Claude's pick, the three answers. */
export const LineOpened: Story = {
  name: "2. A line opened",
  render: () => <ScopePage open="t-icon" />,
};

/** One kept for Later, opened: who kept it and when; Make it an issue, Done, Put back. Later opens by itself to show where it is. */
export const LaterOpened: Story = {
  name: "3. Later, a line opened",
  render: () => <ScopePage open="t-live" />,
};

/** One in Not doing, opened: Put back, or make it an issue after all. */
export const NotDoingOpened: Story = {
  name: "4. Not doing, a line opened",
  render: () => <ScopePage open="t-leafunread" />,
};

/** A kept one somebody simply did: Done, from its own panel or ⋮. It leaves Later; Undo keeps it again. */
export const KeptMarkedDone: Story = {
  name: "5. A kept line marked Done",
  render: () => <ScopePage todos={at("done", "t-answer")} open="t-answer" />,
};

/** A line put back from Later: it waits in Scope to decide again, newest by when it was raised. */
export const PutBack: Story = {
  name: "6. A line put back",
  render: () => <ScopePage todos={at("decide", "t-live")} open="t-live" />,
};

/** Made an issue in another project of the team: it leaves this project's lists, and the panel says where it went. */
export const MadeAnIssueElsewhere: Story = {
  name: "7. Made an issue, in another project",
  render: () => (
    <ScopePage
      todos={TODOS.map((t) =>
        t.id === "t-card"
          ? {
              ...t,
              place: "issue" as const,
              by: MIKY.key,
              byAt: SECONDS_NOW - 60,
              issue: { ref: "TRA-3", project: "transform" },
            }
          : t,
      )}
      open="t-card"
    />
  ),
};

/** Accepted into a follow-up project Claude suggested: the project is made (Planned, this team) with the To-do as its first issue. */
export const MadeAFollowUp: Story = {
  name: "7b. Accepted into a new follow-up project",
  render: () => (
    <ScopePage
      todos={TODOS.map((t) =>
        t.id === "t-comment"
          ? {
              ...t,
              place: "issue" as const,
              was: "decide" as const,
              by: MIKY.key,
              byAt: SECONDS_NOW - 60,
              issue: { ref: "LC-1", project: "Later carried" },
            }
          : t,
      )}
      open="t-comment"
    />
  ),
};

/** Everything answered: Scope to decide says so in one line; Later and Not doing keep their counts. */
export const NothingToDecide: Story = {
  name: "8. Nothing to decide",
  render: () => (
    <ScopePage
      todos={TODOS.map((t) =>
        t.place === "decide"
          ? {
              ...t,
              place:
                t.pick.to === "not" ? ("not" as const) : ("later" as const),
              by: MIKY.key,
              byAt: SECONDS_NOW - 3600,
            }
          : t,
      )}
    />
  ),
};

/** A project with no To-dos at all: nothing under the issues, as today. */
export const NoTodos: Story = {
  name: "9. No To-dos",
  render: () => <ScopePage todos={[]} />,
};

/** While the project's Journal read is out (the To-dos come in it): skeleton rows under the heading, no count. */
export const Loading: Story = {
  name: "10. Loading",
  render: () => <ScopePage read="loading" />,
};

/** The read failed: one line, and Try again. */
export const CouldNotLoad: Story = {
  name: "11. Could not load",
  render: () => <ScopePage read="failed" />,
};

/** A To-do link about another project: the panel names the project and opens it there. */
export const LinkToAnotherProject: Story = {
  name: "12. A To-do Ship cannot place: another project",
  render: () => <ScopePage notPlaced="elsewhere" />,
};

/** A To-do link Ship cannot read: deleted, or in a team you are not in. */
export const LinkUnreadable: Story = {
  name: "13. A To-do Ship cannot place: not readable",
  render: () => <ScopePage notPlaced="unknown" />,
};

/** The Board view: the same lists under the board. */
export const OnTheBoard: Story = {
  name: "14. On the Board",
  render: () => <ScopePage view="board" />,
};
