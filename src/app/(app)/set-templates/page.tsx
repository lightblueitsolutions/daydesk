import type { Metadata } from "next";
import { emailIsSetUp } from "@/lib/email";
import { getWords } from "@/modules/company/mine";
import { deliveriesOnAPage, getDeliveries, getMessages } from "@/modules/messages/data";
import { Channels, DeliveryLog, MessageList, TemplateTabs } from "@/modules/messages/list";
import { pushIsSetUp } from "@/modules/messages/push";
import { templateTabs } from "@/modules/messages/wording";
import { openSettings } from "@/modules/settings/server";
import { getChoices, getTemplates, openWork } from "@/modules/work/data";
import { TemplateList } from "@/modules/work/templates";
import { PageHead } from "@/ui/page";
import { pageOf } from "@/ui/pager";

export const metadata: Metadata = { title: "Template Master" };
export const instant = false;

export default async function TemplateMasterPage({ searchParams }: PageProps<"/set-templates">) {
  const [me, asked, hasWork] = await Promise.all([openSettings("/set-templates"), searchParams, openWork()]);
  const wanted = templateTabs.find((tab) => tab === asked.tab) ?? "messages";
  const tab = wanted === "templates" && !hasWork ? "messages" : wanted;
  const page = pageOf(asked.page);
  const [messages, templates, choices, deliveries, { task, project }] = await Promise.all([
    getMessages(),
    hasWork ? getTemplates() : undefined,
    hasWork && tab === "templates" ? getChoices() : undefined,
    tab === "log" ? getDeliveries(page) : undefined,
    getWords(),
  ]);
  return (
    <>
      <PageHead
        title="Template Master"
        description={`Every message DayDesk sends, by event. Each event has one template per channel, with placeholders, a preview and reset to default.${hasWork ? ` ${task.One} and ${project.one} templates are here too.` : ""}`}
      />
      <TemplateTabs open={tab} events={messages.events.length} templates={templates?.templates.length}>
        {tab === "messages" && <MessageList page={messages} />}
        {tab === "channels" && (
          <Channels page={messages} ready={{ push: pushIsSetUp(), email: emailIsSetUp(), sms: false }} />
        )}
        {templates && choices && <TemplateList page={templates} choices={choices} />}
        {deliveries && <DeliveryLog list={deliveries} page={page} size={deliveriesOnAPage} timeZone={me.time_zone} />}
      </TemplateTabs>
    </>
  );
}
