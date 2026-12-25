"use client";

import { useState } from "react";
import { momentWords, type When } from "@/modules/devices/device";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, TextArea } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { sendDispute } from "./actions";
import { alertsOnAPage, alertText, disputeWords, myAlertsPage, nameOf, signOf, type MyAlert } from "./alerts";

export const MyAlertsHead = () => (
  <PageHead
    title="My alerts and disputes"
    description="Interactive mode: you see your own alerts and can dispute one with a comment. Your manager accepts or rejects."
  />
);

/** What was raised about the person who looks. Only in Interactive mode. */
export function MyAlerts(props: { found: number; alerts: MyAlert[]; page: number; when: When }) {
  const { found, alerts, page, when } = props;
  const words = useTerms();
  const [disputed, dispute] = useState<MyAlert>();
  return (
    <>
      <Panel title="Alerts" flush>
        {alerts.map((alert) => (
          <div className="li" key={alert.id}>
            <span className={`ic ${signOf(alert.type).kind}`}>
              <Icon name="bell" size={14} />
            </span>
            <div className="bd">
              <b>{nameOf(alert, words)}</b>
              <p>{alertText(alert, words)}</p>
              {alert.dispute && (
                <p style={{ overflowWrap: "anywhere" }}>
                  Your dispute: &quot;{alert.dispute.comment}&quot; · {disputeWords[alert.dispute.state][1]}
                </p>
              )}
            </div>
            <span className="row nw">
              <span className="ts">{momentWords(alert.at, when, true)}</span>
              {alert.dispute ? (
                <Badge kind={disputeWords[alert.dispute.state][0]}>{disputeWords[alert.dispute.state][1]}</Badge>
              ) : (
                <Button small onClick={() => dispute(alert)}>
                  Dispute
                </Button>
              )}
            </span>
          </div>
        ))}
        {!alerts.length && <div className="empty">No alerts for you.</div>}
      </Panel>
      <Pager
        page={page}
        size={alertsOnAPage}
        total={found}
        address={(next) => (next > 1 ? `${myAlertsPage}?page=${next}` : myAlertsPage)}
      />
      {disputed && (
        <FormPopup
          title="Dispute this alert"
          save={(typed) => sendDispute(disputed.id, typed)}
          saveLabel="Send dispute"
          done="Dispute sent to your manager"
          onClose={() => dispute(undefined)}
        >
          <TextArea name="comment" label="Why is this alert wrong?" placeholder="Explain briefly" maxLength={500} />
        </FormPopup>
      )}
    </>
  );
}
