import { ButtonLink } from "./button";
import { PageHead } from "./page";

/** Also shown for a record the person may not see, so nothing hints that it exists. */
export function NotFound({ home }: { home: string }) {
  return (
    <>
      <PageHead title="Page not found" />
      <div className="card">
        <div className="empty">
          This page doesn&apos;t exist.{" "}
          <ButtonLink look="main" small href={home}>
            Go home
          </ButtonLink>
        </div>
      </div>
    </>
  );
}
