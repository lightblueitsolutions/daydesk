import type { ReactNode } from "react";
import { ThemeButton } from "@/frame/theme";
import { ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Logo } from "@/ui/logo";
import { tooManyTries } from "./words";

const isPreview = process.env.NEXT_PUBLIC_APP_ENVIRONMENT === "preview";

type Beside = { title?: ReactNode; words?: ReactNode; foot?: ReactNode; children: ReactNode };

/** The brand beside a page that stands outside the frame. It says what DayDesk is, unless the page has its own words. */
export function BesideBrand({ title, words, foot, children }: Beside) {
  return (
    <main className="auth" id="main">
      <div className="brandside">
        <div className="row">
          <Logo />
          <b style={{ fontSize: 18 }}>DayDesk</b>
        </div>
        <div>
          {title ?? <div className="title">Know how the workday went.</div>}
          <p>
            {words ?? (
              <>
                One sign-in for both DayDesk sites: Monitoring at <span className="mono">monitor.daydesk.in</span> and
                Work at <span className="mono">work.daydesk.in</span>.
              </>
            )}
          </p>
        </div>
        {/* The space holds the line, so that the words above stay in the middle. */}
        {foot ?? <span className="small">{isPreview ? "Preview · demo data only" : "\u00a0"}</span>}
      </div>
      <div className="formside">
        <div className="card">{children}</div>
      </div>
    </main>
  );
}

export function CardHead({ title, late, children }: { title: string; late?: boolean; children?: ReactNode }) {
  return (
    <div className="ch">
      <h1 className="card-title" style={{ overflowWrap: "anywhere" }}>
        {late && <Icon name="clock" size={14} />} {title}
      </h1>
      {children}
    </div>
  );
}

export function CardFoot({ children }: { children?: ReactNode }) {
  return (
    <div className="row" style={{ borderTop: "1px solid var(--line)", padding: "10px 16px" }}>
      {children}
      <span className="sp" />
      <ThemeButton small />
    </div>
  );
}

const toSignIn = (
  <div className="row">
    <ButtonLink look="main" small href="/sign-in">
      Go to sign-in
    </ButtonLink>
  </div>
);

export function ExpiredInvitation() {
  return (
    <>
      <CardHead title="This invitation has expired" late />
      <div className="cb stack">
        <p>Invitations last 7 days. Ask your company&apos;s Super Admin or Admin to send a new one.</p>
        {toSignIn}
      </div>
    </>
  );
}

/** For an address that tried many links that don't exist. */
export function TooManyLinks({ seconds }: { seconds: number }) {
  return (
    <>
      <CardHead title="Try again later" late />
      <div className="cb stack">
        <p>{tooManyTries(seconds)}</p>
        {toSignIn}
      </div>
    </>
  );
}

/** Preview links don't hold the key that these pages need. */
export function NotOnPreviews({ title, what }: { title: string; what: "Codes" | "Invitations" }) {
  return (
    <>
      <CardHead title={title} />
      <div className="cb stack">
        <p>{what} aren&apos;t available on preview links.</p>
        {toSignIn}
      </div>
    </>
  );
}
