import { Button, ButtonLink } from "./button";

/** The page that an address asks for. Anything else is the first one. */
export const pageOf = (asked: unknown) => Math.max(1, Number(/^\d{1,6}$/.exec(String(asked))?.[0] ?? 1));

type Props = { page: number; size: number; total: number } & (
  | { address: (page: number) => string }
  /** For a list that the page has whole. */
  | { turn: (page: number) => void }
);

/** Previous and Next under a list that has more than one page. */
export function Pager({ page, size, total, ...where }: Props) {
  if (total <= size && page === 1) return null;
  const first = (page - 1) * size + 1;
  const to = (other: number, icon: "chevron-left" | "chevron-right", word: string) =>
    "address" in where ? (
      <ButtonLink small icon={icon} href={where.address(other)}>
        {word}
      </ButtonLink>
    ) : (
      <Button small icon={icon} onClick={() => where.turn(other)}>
        {word}
      </Button>
    );
  return (
    <nav className="row" style={{ padding: "8px 12px" }} aria-label="Pages">
      <span className="small muted">
        {first > total ? `Nothing here, of ${total}` : `${first} to ${Math.min(total, page * size)} of ${total}`}
      </span>
      <span className="sp" />
      {page > 1 ? (
        to(Math.min(page - 1, Math.ceil(total / size) || 1), "chevron-left", "Previous")
      ) : (
        <Button small icon="chevron-left" disabled>
          Previous
        </Button>
      )}
      {page * size < total ? (
        to(page + 1, "chevron-right", "Next")
      ) : (
        <Button small icon="chevron-right" disabled>
          Next
        </Button>
      )}
    </nav>
  );
}
