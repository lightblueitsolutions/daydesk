import { Button, ButtonLink } from "./button";

/** The page that an address asks for. Anything else is the first one. */
export const pageOf = (asked: unknown) => Math.max(1, Number(/^\d{1,6}$/.exec(String(asked))?.[0] ?? 1));

/** Previous and Next under a list that has more than one page. */
export function Pager(props: { page: number; size: number; total: number; address: (page: number) => string }) {
  const { page, size, total, address } = props;
  if (total <= size && page === 1) return null;
  const first = (page - 1) * size + 1;
  return (
    <nav className="row" style={{ padding: "8px 12px" }} aria-label="Pages">
      <span className="small muted">
        {first > total ? `Nothing here, of ${total}` : `${first} to ${Math.min(total, page * size)} of ${total}`}
      </span>
      <span className="sp" />
      {page > 1 ? (
        <ButtonLink small icon="chevron-left" href={address(Math.min(page - 1, Math.ceil(total / size) || 1))}>
          Previous
        </ButtonLink>
      ) : (
        <Button small icon="chevron-left" disabled>
          Previous
        </Button>
      )}
      {page * size < total ? (
        <ButtonLink small icon="chevron-right" href={address(page + 1)}>
          Next
        </ButtonLink>
      ) : (
        <Button small icon="chevron-right" disabled>
          Next
        </Button>
      )}
    </nav>
  );
}
