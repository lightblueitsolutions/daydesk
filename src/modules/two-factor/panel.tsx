"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { stepPage, steps } from "@/modules/sign-in/addresses";
import { Button, ButtonLink } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormProblem, SettingRow, Switch } from "@/ui/form";
import { Badge, Tag } from "@/ui/marks";
import { showToast } from "@/ui/toast";
import { renewBackupCodes, switchTwoFactorOff } from "./actions";
import { BackupCodes } from "./backup-codes";
import type { TwoFactor } from "./data";

const setUpPage = stepPage(steps.setUp, { next: "/me-profile" });
const ways = { app: "authenticator app", email: "emailed code" };

/** Two-factor and backup codes, in My profile. */
export function TwoFactorRows({ mine }: { mine: TwoFactor }) {
  const { choice, method } = mine;
  const required = choice === "mandatory";
  const asks = {
    mandatory: "Required for your role",
    optional: "Optional for your role",
    off: "Not used for your role",
  };
  const detail = choice !== "off" && method ? `${asks[choice]} · ${ways[method]}` : asks[choice];
  const changes = choice !== "off" && method && (
    <ButtonLink small href={setUpPage}>
      Change
    </ButtonLink>
  );
  return (
    <>
      <SettingRow title="Two-factor" detail={detail}>
        {changes}
        {choice === "off" ? (
          <Tag>Off</Tag>
        ) : method && (required || !mine.may_turn_off) ? (
          <Badge kind="success">On</Badge>
        ) : required ? (
          <ButtonLink small href={setUpPage}>
            Set up
          </ButtonLink>
        ) : (
          <TwoFactorSwitch on={Boolean(method)} />
        )}
      </SettingRow>
      {mine.backup_codes === null ? (
        <SettingRow title="Lost your phone?" detail="Ask an Admin to reset two-factor.">
          {null}
        </SettingRow>
      ) : (
        <SettingRow title="Backup codes" detail={`Use one if you lose your phone · ${mine.backup_codes} left`}>
          {method && <NewCodes />}
        </SettingRow>
      )}
    </>
  );
}

function TwoFactorSwitch({ on }: { on: boolean }) {
  const router = useRouter();
  const [shown, show] = useOptimistic(on);
  const [busy, start] = useTransition();
  const change = (next: boolean) =>
    start(async () => {
      show(next);
      if (next) return router.push(setUpPage);
      const problem = await switchTwoFactorOff().catch((error) => {
        // Moving to the page for a fresh code also arrives here.
        unstable_rethrow(error);
        return "Couldn't switch it off. Try again.";
      });
      showToast(problem ?? "Two-factor off");
    });
  return (
    <Switch label="Two-factor" checked={shown} disabled={busy} onChange={(event) => change(event.target.checked)} />
  );
}

function NewCodes() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button small onClick={() => setOpen(true)}>
        New codes
      </Button>
      {open && <NewCodesPopup onClose={() => setOpen(false)} />}
    </>
  );
}

function NewCodesPopup({ onClose }: { onClose: () => void }) {
  const [codes, setCodes] = useState<string[]>();
  const [problem, setProblem] = useState<string>();
  const [busy, start] = useTransition();
  const make = () =>
    start(async () => {
      setProblem(undefined);
      try {
        setCodes(await renewBackupCodes());
      } catch (error) {
        unstable_rethrow(error);
        setProblem("Couldn't make new codes. Try again.");
      }
    });
  // Closing by accident would lose the codes for good, so only Done closes the pop-up once they show.
  const close = () => (codes ? setProblem("Tick the box once you have saved them, then press Done.") : onClose());
  return (
    <Popup title="Backup codes" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!codes) return make();
          if (new FormData(event.currentTarget).get("saved")) onClose();
          else setProblem("Tick the box once you have saved them.");
        }}
      >
        <div className="bb">
          {codes ? (
            <BackupCodes codes={codes} />
          ) : (
            <p>Codes show only once, when they are made. New ones cancel the ones you have.</p>
          )}
          <FormProblem>{problem}</FormProblem>
        </div>
        <div className="bf">
          {!codes && (
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
          )}
          <Button type="submit" look="main" disabled={busy}>
            {codes ? "Done" : "Make new codes"}
          </Button>
        </div>
      </form>
    </Popup>
  );
}
