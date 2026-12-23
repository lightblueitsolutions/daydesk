"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useTimeIn } from "@/frame/clock";
import { duration } from "@/lib/formats";
import { clockIn, nowWords } from "@/modules/activity/day";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Figures } from "@/ui/figures";
import { Badge, StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Avatar } from "@/ui/people";
import { EmptyState } from "@/ui/states";
import { showToast } from "@/ui/toast";
import { addressOf, boardPage, onAPage, type Board } from "./overview";

export function BoardHead({ actions }: { actions?: ReactNode }) {
  const { location } = useTerms();
  return (
    <PageHead
      over="Live · updates every minute"
      title="Working now"
      description={`Per ${location.one}: people working, idle and offline.`}
      actions={
        <>
          <span className="badge live">Live</span>
          {actions}
        </>
      }
    />
  );
}

const everyMinute = 60_000;
const all = "all";

type Props = {
  board: Board;
  /** The location that the address asks for. */
  place?: string;
  page: number;
  /** The reader's own clock. */
  timeZone: string;
};

/** The board, which looks for news each minute while the page is in view. */
export function WorkingNow({ board: first, place, page, timeZone }: Props) {
  const router = useRouter();
  const { location } = useTerms();
  const [, start] = useTransition();
  const { board, paused, look } = useBoard(first, addressOf("/api/board", { place, page }));
  // The location that is there, which isn't the one asked for when the reader sees nobody at that one.
  const [chosen, choose] = useOptimistic((board.by_place && board.places[0]?.id) || all);
  const time = useTimeIn(timeZone);
  const refresh = async () => {
    if (await look()) showToast(`Updated ${clockIn(new Date().toISOString(), timeZone)}`);
  };
  return (
    <>
      <BoardHead
        actions={
          <Button icon="refresh" onClick={refresh}>
            Refresh
          </Button>
        }
      />
      <div className="stack">
        {paused && (
          <div className="ban danger" role="alert">
            <StatusMark kind="danger" />
            <span className="sp">
              <b>Live board paused: reconnecting.</b>
            </span>
            <Button small icon="refresh" onClick={refresh}>
              Try again
            </Button>
          </div>
        )}
        {board.started ? (
          <>
            <Figures
              figures={[
                { label: "Working", mark: "success", value: board.working, note: "active in the last 15 minutes" },
                { label: "Idle", mark: "warning", value: board.idle, note: "no input for 5+ minutes" },
                {
                  label: "Offline or not started",
                  mark: "offline",
                  value: board.people - board.working - board.idle,
                  note: "includes Private time",
                },
                { label: "Time now", icon: "clock", value: time || "—", note: timeZone },
              ]}
            />
            {board.choices.length > 1 && (
              <Chips
                label={location.One}
                options={[
                  // For so many people there is no board of everyone.
                  ...(board.people > 5000 ? [] : [[all, `All ${location.many}`] as const]),
                  ...board.choices.map(({ id, name }) => [id, name] as const),
                ]}
                chosen={chosen}
                choose={(next) =>
                  start(() => {
                    choose(next);
                    router.replace(addressOf(boardPage, { place: next === all ? undefined : next }), { scroll: false });
                  })
                }
              />
            )}
            <div className={board.places.length > 1 ? "grid g2" : "stack"}>
              {board.places.map((one) => (
                <Panel
                  key={one.id}
                  title={[one.name, one.city].filter(Boolean).join(" · ")}
                  flush
                  actions={<span className="ts">{`${one.working}/${one.total} working`}</span>}
                >
                  {one.people.map((person) => {
                    const [mark, words] = nowWords[person.state];
                    return (
                      <Link key={person.number} className="li" href={`/person-${person.number}?day=${person.day}`}>
                        <Avatar name={person.name} mark={mark} />
                        <div className="bd">
                          <b>{person.name}</b>
                          <p>
                            {person.area} ·{" "}
                            {person.since
                              ? `since ${clockIn(person.since, person.time_zone)} · ${duration(person.worked ?? 0)} worked`
                              : "no activity today"}
                          </p>
                        </div>
                        <Badge kind={mark}>{words}</Badge>
                      </Link>
                    );
                  })}
                  {board.by_place ? (
                    <Pager
                      page={page}
                      size={onAPage}
                      total={one.total}
                      address={(other) => addressOf(boardPage, { place: one.id, page: other })}
                    />
                  ) : (
                    one.total > one.people.length && (
                      <div className="li">
                        <span className="small muted sp">{`The first ${one.people.length} of ${one.total}`}</span>
                        <ButtonLink small href={addressOf(boardPage, { place: one.id })}>
                          Show all
                        </ButtonLink>
                      </div>
                    )
                  )}
                </Panel>
              ))}
            </div>
          </>
        ) : (
          <EmptyState text="Nobody has started yet today." />
        )}
      </div>
    </>
  );
}

/** What the board shows, and whether the last look for news failed. */
function useBoard(first: Board, address: string) {
  const router = useRouter();
  const [state, setState] = useState({ first, board: first, paused: false });
  // The page was loaded for another place or page since.
  if (state.first !== first) setState({ first, board: first, paused: false });
  const lookedAt = useRef(0);
  const look = async () => {
    const answer = await fetch(address, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(
      () => undefined,
    );
    // The page then asks for the sign-in itself.
    if (answer?.status === 401) return router.refresh();
    const board: Board | undefined = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
    if (board) lookedAt.current = Date.now();
    // An answer that comes after the person went to another place is not for this page any more.
    setState((last) => (last.first === first ? { ...last, board: board ?? last.board, paused: !board } : last));
    return !!board;
  };
  const onTime = useEffectEvent(() => {
    if (document.visibilityState === "visible") void look();
  });
  const onShow = useEffectEvent(() => {
    // Back from another page, which kept this one as it was.
    if (lookedAt.current && Date.now() - lookedAt.current > 5000) onTime();
    lookedAt.current ||= Date.now();
  });
  useEffect(() => {
    onShow();
    const timer = setInterval(onTime, everyMinute);
    document.addEventListener("visibilitychange", onTime);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onTime);
    };
  }, []);
  return { ...state, look };
}
