import type { ReactNode } from "react";
import { ThemeButton } from "@/frame/theme";
import { ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Logo } from "@/ui/logo";

const isPreview = process.env.NEXT_PUBLIC_APP_ENVIRONMENT === "preview";

/** The brand beside every page before the sign-in. */
export function BesideBrand({ children }: { children: ReactNode }) {
  return (
    <main className="auth" id="main">
      <div className="brandside">
        <div className="row">
          <Logo />
          <b style={{ fontSize: 18 }}>DayDesk</b>
        </div>
        <div>
          <div className="title">Know how the workday went.</div>
          <p>
            One sign-in for both DayDesk sites: Monitoring at <span className="mono">monitor.daydesk.in</span> and Work
            at <span className="mono">work.daydesk.in</span>.
          </p>
        </div>
        {/* The space holds the line, so that the words above stay in the middle. */}
        <span className="small">{isPreview ? "Preview · demo data only" : "\u00a0"}</span>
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
      <h1 className="card-title">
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

/** Preview links don't hold the key that these pages need. */
export function NotOnPreviews({
  title,
  what,
}: {
  title: string;
  what: "Codes" | "Invitations" | "Authenticator apps";
}) {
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
