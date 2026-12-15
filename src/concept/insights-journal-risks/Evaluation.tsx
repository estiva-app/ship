/**
 * CONCEPT, 14 Dec — a signal's note and how it held up (Miky, after Jack Dorsey's HBR talk on reviewing decisions):
 * - Note (accepted, A+C): one short line of title, then an optional note under it. The AI drafts the note whenever it marks
 *   a signal; a person's edit makes it theirs. A person's own quick mark may stay title-only.
 * - How it held up: what happened to it once it was in, from four things — thumbs, use, being replaced (and why), and its
 *   project's outcome read by the dreaming loop. The outcome goes to whoever decided first, until they share it.
 */
import { useState } from "react";
import { IconLock, IconSparkles } from "@tabler/icons-react";
import {
  Button,
  Card,
  EditableText,
  Link,
  Property,
  Select,
} from "@estiva-app/ui";
import { ForAgents, keeperOf } from "./Feedback";
import { PanelSection, Quiet } from "./PanelParts";
import type { Item } from "./fixtures";

/** The signal's note under its title: click to edit; who drafted it, while nobody has made it theirs. */
export function Note({ item }: { item: Item }) {
  const [text, setText] = useState(item.summary ?? "");
  const [edited, setEdited] = useState(false);
  const drafted = item.noteBy?.bot && !edited;
  return (
    <span className="flex flex-col gap-1">
      {/* EditableText takes the size and colour around it. */}
      <span className="text-body-2 text-text-secondary">
        <EditableText
          label="Note"
          placeholder="Add context"
          multiline
          value={text}
          onCommit={(t) => {
            setText(t);
            setEdited(true);
            return true;
          }}
        />
      </span>
      {drafted && (
        <span className="inline-flex items-center gap-1">
          <IconSparkles
            size={12}
            stroke={1.5}
            className="shrink-0 text-text-muted"
          />
          <Quiet>{`Drafted by ${item.noteBy?.name} when it marked this`}</Quiet>
        </span>
      )}
    </span>
  );
}

const VERDICT = {
  held: "Held up",
  part: "Held up, in part",
  wrong: "Did not hold up",
} as const;
const REASON = { facts: "The facts changed", wrong: "It was wrong" } as const;

/** Whether its outcome is yours to see yet: its decider sees it first, everyone once it is shared. */
const seesOutcome = (item: Item, me: string, shared: boolean) =>
  shared || (item.decidedBy ?? item.acceptedBy)?.key === me;

/** One line that says where it stands, from the strongest thing known. */
function verdictOf(item: Item, me: string, shared: boolean): string {
  const h = item.heldUp;
  if (h?.outcome && seesOutcome(item, me, shared))
    return VERDICT[h.outcome.verdict];
  if (h?.replaced)
    return `Replaced: ${REASON[h.replaced.reason].toLowerCase()}`;
  if (item.thumbs?.down?.length) return "Questioned";
  return "Too early to tell";
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** How it held up, as a section after what it says: shown once it is in and something has happened to it. */
/**
 * `bare` (15 Dec, Miky: "Yes, redraw it" in the use view): inside a use's Impact, which has its own heading and its own
 * "did it help" thumbs, so no section and no Thumbs line; the stage, a replacement and its reason, and the close.
 */
export function HeldUp({ item, me = "miky", bare = false }: { item: Item; me?: string; bare?: boolean }) {
  const [shared, setShared] = useState(!!item.heldUp?.outcome?.shared);
  const h = item.heldUp;
  const [reason, setReason] = useState<string>(h?.replaced?.reason ?? "facts");
  if (item.status === "proposed" || item.status === "rejected") return null;
  if (!h && !item.helps && !item.thumbs) return null;
  const up = item.thumbs?.up?.length ?? 0;
  const down = item.thumbs?.down?.length ?? 0;
  const decider = item.decidedBy ?? item.acceptedBy ?? keeperOf(item);
  const mine = decider?.key === me;
  // The verdict follows the reason as it is picked now.
  const now: Item = h?.replaced
    ? {
        ...item,
        heldUp: {
          ...h,
          replaced: { ...h.replaced, reason: reason as "facts" | "wrong" },
        },
      }
    : item;
  const body = (
      <div className="flex flex-col gap-3">
        <span className="text-body-2-strong text-text-primary">
          {verdictOf(now, me, shared)}
        </span>
        <div className="flex flex-col gap-2">
          {!bare && (up > 0 || down > 0) && (
            <Property label="Thumbs" className="items-start">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-caption text-text-primary">
                  {[up && `${up} right`, down && `${down} wrong`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {item.thumbs?.down?.[0]?.what && (
                  <Quiet>{`${item.thumbs.down[0].by.name}: “${item.thumbs.down[0].what}”`}</Quiet>
                )}
              </span>
            </Property>
          )}
          {!bare && <ForAgents item={item} />}
          {h?.replaced && (
            <Property label="Replaced" className="items-start">
              <span className="flex min-w-0 flex-col gap-1">
                <Link href="#" variant="quiet">
                  {h.replaced.by}
                </Link>
                <Quiet>{`${h.replaced.ago}, after ${h.replaced.after}`}</Quiet>
                {/* Whoever replaced it says why: a call that met new facts is not a bad call. They can change it. */}
                {h.replaced.chosenBy.key === me ? (
                  <Select
                    size="small"
                    fill="wash"
                    className="w-auto self-start"
                    ariaLabel="Why it was replaced"
                    value={reason}
                    onChange={setReason}
                    options={Object.entries(REASON).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                  />
                ) : (
                  <span className="text-caption text-text-primary">
                    {REASON[h.replaced.reason]}
                  </span>
                )}
                <Quiet>{`${h.replaced.chosenBy.name}: “${h.replaced.why}”`}</Quiet>
              </span>
            </Property>
          )}
          {h?.outcome && (
            <Property label="Outcome" className="items-start">
              {seesOutcome(item, me, shared) ? (
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-caption text-text-primary">
                    {h.outcome.result}
                  </span>
                  <Quiet>{`${h.outcome.source} · project done ${h.outcome.when}`}</Quiet>
                </span>
              ) : (
                <Quiet>{`${decider?.name} sees it first`}</Quiet>
              )}
            </Property>
          )}
        </div>
        {/* The dreaming loop's reading, judged on what was known when it was decided, and what the AI takes from it. */}
        {h?.outcome && seesOutcome(item, me, shared) && (
          <Card fill="inset" className="flex flex-col gap-2 p-3">
            <span className="inline-flex items-center gap-1">
              <IconSparkles
                size={12}
                stroke={1.5}
                className="shrink-0 text-text-muted"
              />
              <Quiet>When the project closed, Claude read it</Quiet>
            </span>
            <span className="text-body-2 text-text-primary">
              {h.outcome.reading}
            </span>
            <span className="text-body-2 text-text-secondary">
              <span className="text-text-muted">Claude learns: </span>
              {h.outcome.learns}
            </span>
            {mine &&
              (shared ? (
                <span className="flex items-center justify-between gap-3">
                  <Quiet>Shared with the team</Quiet>
                  <Button
                    variant="muted"
                    size="small"
                    onClick={() => setShared(false)}
                  >
                    Undo
                  </Button>
                </span>
              ) : (
                <span className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1">
                    <IconLock
                      size={12}
                      stroke={1.5}
                      className="shrink-0 text-text-muted"
                    />
                    <Quiet>Only you see this reading</Quiet>
                  </span>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => setShared(true)}
                  >
                    Share with the team
                  </Button>
                </span>
              ))}
          </Card>
        )}
      </div>
  );
  return bare ? body : <PanelSection title="How it held up">{body}</PanelSection>;
}
