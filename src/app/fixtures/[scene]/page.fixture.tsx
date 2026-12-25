import { Suspense, type ComponentProps, type ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import type { SaveResult } from "@/ui/form";
import { Button } from "@/ui/button";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { EmptyState, LoadingState } from "@/ui/states";
import type { FrameProps } from "@/frame/types";
import { DemoFrame } from "../demo-frame";
import { FailedState } from "../failed-state";
import {
  demoAiActivity,
  demoAiLinks,
  demoAiRoles,
  demoAllowed,
  demoAssistants,
  demoFigures,
  demoLink,
  littleAllowed,
  noAiActivity,
  noFigures,
  oddAiActivity,
  oddAiLinks,
  oddAsks,
} from "../ai";
import { ActivityList } from "@/modules/ai/activity-list";
import { AllowCard } from "@/modules/ai/allow";
import { MyAssistant } from "@/modules/ai/my-assistant";
import { ConnectorHead, ConnectorSettings } from "@/modules/ai/settings";
import { Teams } from "../teams";
import {
  demoChoices,
  demoHistory,
  privateLaptop,
  demoNow,
  demoDevice,
  demoDeviceList,
  noDevices,
  oldHistory,
} from "../devices";
import { demoDay, demoPeople, demoPeriod, demoPersonDay, demoTyped, nothingTyped, onlyClicked } from "../activity";
import { DayPicker } from "@/modules/activity/day-picker";
import { backToPeople } from "@/modules/activity/day";
import { PeopleHead } from "@/modules/activity/head";
import { PeopleList } from "@/modules/activity/people";
import { PeriodPicker } from "@/modules/activity/period-picker";
import { PersonDay } from "@/modules/activity/person";
import { InsightsHead, InsightsPage } from "@/modules/insights/page";
import { allowedOnly, crowdedInsights, demoInsights, noInsights, readInsights } from "../insights";
import { TypingHead, TypingList } from "@/modules/activity/typing";
import {
  demoBoard,
  allDemoTasks,
  demoChoices as workChoices,
  demoFound,
  demoHome,
  demoMine,
  emptyHome,
  ganttTasks,
  nothingFound,
  noWork,
  oddTasks,
  quietHome,
  demoProject,
  demoProjects,
  allChecks,
  demoChecks,
  demoEstimates,
  demoReports,
  demoSheet,
  demoSheets,
  demoUntagged,
  fullReports,
  handSheet,
  myReports,
  myUntagged,
  noEstimates,
  noReports,
  noSheets,
  noUntagged,
  oddEstimates,
  returnedSheet,
  seenSheets,
  sheetToDecide,
  demoTask,
  noChecks,
  noLists,
  demoTimer,
  forgotten,
  stoppedTask,
  demoTasks,
  doneTask,
  newProject,
  noProjects,
  noTasks,
  demoArchive,
  demoFields,
  demoOrg,
  demoRecurring,
  demoTemplates,
  fullTask,
  noArchive,
  noFields,
  noRecurring,
  noTemplates,
} from "../work";
import {
  demoBudget,
  demoBudgets,
  demoClients,
  demoRates,
  noBudget,
  noBudgets,
  noClients,
  noRates,
  oddBudgets,
  oddClients,
  oddRates,
  overBudget,
} from "../billing";
import type { BudgetsPage, ClientsPage, RatesPage } from "@/modules/work/billing";
import { Budgets, BudgetsHead } from "@/modules/work/budgets";
import { Clients, ClientsHead } from "@/modules/work/clients";
import { Rates, RatesHead } from "@/modules/work/rates";
import { OneProject } from "@/modules/work/project";
import { CompanyFields, FieldsHead } from "@/modules/work/fields";
import { OrgAndArchive, OrgHead } from "@/modules/work/org";
import { RecurringHead, RecurringList } from "@/modules/work/recurring";
import type { RecurringPage, TemplatesPage } from "@/modules/work/setup";
import { TemplateList, TemplatesHead } from "@/modules/work/templates";
import { ProjectList, ProjectsHead } from "@/modules/work/projects";
import { Checks, ChecksHead } from "@/modules/work/checks-page";
import type { ChecksPage, Shown } from "@/modules/work/checks";
import { Estimates, EstimatesHead } from "@/modules/work/estimates";
import type { EstimatesPage, ReportsPage, Sheet, SheetsPage, SheetTab, UntaggedPage } from "@/modules/work/reconcile";
import { Reports, ReportsHead } from "@/modules/work/reports";
import { OneSheet, Timesheets, TimesheetsHead } from "@/modules/work/timesheets";
import { Untagged, UntaggedHead } from "@/modules/work/untagged";
import { OneTask } from "@/modules/work/task";
import { AllTasksHead } from "@/modules/work/tasks";
import { Home, HomeHead } from "@/modules/work/home";
import { MyTasks, MyWorkHead } from "@/modules/work/mine";
import { TaskViews } from "@/modules/work/views";
import { Results, SearchHead } from "@/modules/search/results";
import type { SearchResults } from "@/modules/search/search";
import type { TimerNow } from "@/modules/work/timer";
import type { TasksPage, View } from "@/modules/work/work";
import type { Wall } from "@/modules/live/live";
import { LiveHead, LiveWall } from "@/modules/live/page";
import { AllDevicesHead } from "@/modules/devices/head";
import { DeviceList } from "@/modules/devices/list";
import { OneDevice } from "@/modules/devices/one";
import type { DevicePage } from "@/modules/devices/device";
import type { Clips } from "@/modules/recordings/clips";
import { Recordings, RecordingsHead } from "@/modules/recordings/page";
import { PrintJobs, PrintJobsHead } from "@/modules/printing/page";
import { PeripheralLogs, PeripheralsHead } from "@/modules/device-logs/peripherals";
import { LocationHead, Snapshots } from "@/modules/device-logs/location";
import type { Peripherals, Log, Network, NetworkAsked, SignIns, Snapshot } from "@/modules/device-logs/logs";
import { Connections, NetworkHead } from "@/modules/device-logs/network";
import { FailedSignIns, SignInsHead } from "@/modules/device-logs/sign-ins";
import type { Prints } from "@/modules/printing/prints";
import type { Found } from "@/modules/screen-text/found";
import { Results as TextResults, ScreenTextHead, SearchBox } from "@/modules/screen-text/page";
import { DeliveryLog, TemplateTabs } from "@/modules/messages/list";
import { aboutTemplates } from "@/modules/messages/wording";
import { UninstallHead, UninstallList } from "@/modules/uninstall/page";
import type { UninstallRequests } from "@/modules/uninstall/uninstall";
import { productWords } from "@/modules/words/words";
import { demoDeliveries } from "../messages";
import {
  demoRule,
  demoRules,
  fullRule,
  newDemoRule,
  newProfileRule,
  trialRule,
  blockingRule,
  profileRule,
  noRules,
  oddRules,
} from "../rules";
import { OneMessage } from "@/modules/messages/one";
import type { EventSettings } from "@/modules/messages/wording";
import {
  companyProfile,
  demoOthers,
  demoProfile,
  demoProfileChoices,
  demoProfiles,
  demoRequests,
  demoTools,
  newDemoProfile,
  noProfiles,
  noTools,
  oddProfile,
  oddProfiles,
  oddRequests,
  oddTools,
  readProfile,
  readProfiles,
} from "../profiles";
import { ProfileEditor } from "@/modules/profiles/editor";
import type { AskedApp, ProfilePage, ProfilesPage } from "@/modules/profiles/list";
import { Profiles, ProfilesHead, type Tools } from "@/modules/profiles/list-page";
import { RuleEditor } from "@/modules/rules/editor";
import { Rules, RulesHead } from "@/modules/rules/list";
import type { RulePage, RulesPage } from "@/modules/rules/rules";
import { MyAlerts, MyAlertsHead } from "@/modules/alerts/mine";
import { Alerts, AlertsHead } from "@/modules/alerts/page";
import { AlertRules } from "@/modules/alerts/rules";
import type { AlertRulesPage, AlertsPage, AlertTab, MyAlert } from "@/modules/alerts/alerts";
import {
  demoAlertRules,
  demoAlerts,
  demoDisputes,
  demoMyAlerts,
  noAlerts,
  oddDisputes,
  oddMyAlerts,
  oneAlert,
  oneDisputed,
  oneOfAPc,
  oneResolved,
  oneToRead,
  readAlertRules,
  silencedAlerts,
} from "../alerts";
import { demoUninstalls, myUninstalls, noUninstalls, oddUninstalls } from "../uninstall";
import { Shots } from "@/modules/screenshots/page";
import type { ShotsDay } from "@/modules/screenshots/shots";
import { RightMissing } from "@/ui/locked";
import { SubscriptionPage } from "@/modules/subscription/page";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { SupportHead } from "@/modules/support/head";
import { SupportAccess } from "@/modules/support/panel";
import { demoFour, demoWall, noWall, oddWall } from "../live";
import { Four, One } from "../live-windows";
import {
  demoConnections,
  demoCopies,
  demoHits,
  demoDeviceLogs,
  demoPrints,
  demoScans,
  demoSignIns,
  demoSnapshots,
  demoUsb,
  lockedCopies,
  lockedPrints,
  noConnections,
  noCopies,
  noHits,
  noPrints,
  noSignIns,
  noSnapshots,
  noUsb,
  oddConnections,
  oddCopies,
  oddHits,
  oddPrints,
  oddScans,
  oddSignIns,
  someHits,
} from "../logs";
import { demoClips, noClips, oddClips } from "../clips";
import { demoShots, noShots, oddShots, shotsOff, small } from "../shots";
import { demoSubscription } from "../subscription";
import {
  crowdNow,
  demoArea,
  demoMyDay,
  demoPlace,
  demoPlaces,
  demoSummary,
  demoWorkingNow,
  emptyMyDay,
  emptyPlace,
  nobodyNow,
  noSummary,
  oddPlace,
  oddSummary,
} from "../overview";
import { BoardHead, WorkingNow } from "@/modules/overview/board";
import { MyDay, MyDayHead } from "@/modules/overview/my-day";
import type { Board, MyDay as Days, Place as OnePlace, Summary } from "@/modules/overview/overview";
import { NoAccess, PlaceHead, PlacePage } from "@/modules/overview/place";
import { Places, PlacesHead } from "@/modules/overview/places";
import { SummaryHead, SummaryPage } from "@/modules/overview/summary";
import { DownloadButton } from "@/modules/reports/download";
import { ReportFilters } from "@/modules/reports/filters";
import { ReportList, ReportsHead as ReportListHead } from "@/modules/reports/list";
import { ReportHead, ReportRows } from "@/modules/reports/report";
import { ScheduleList, SchedulesHead } from "@/modules/reports/schedule-list";
import type { SchedulesPage } from "@/modules/reports/schedules";
import { ImportHead, ImportSteps, type Step } from "@/modules/import/import";
import type { Answer } from "@/modules/reports/reports";
import { ScorecardHead, ScorecardRows } from "@/modules/reports/scorecard";
import { Targets, TargetsHead } from "@/modules/targets/page";
import type { TargetsPage } from "@/modules/targets/targets";
import {
  demoImported,
  demoPreview,
  demoReportChoices,
  demoSchedules,
  demoFilters,
  demoReport,
  demoScorecard,
  demoTargets,
  emptyReport,
  goodPreview,
  emptyScorecard,
  largeReport,
  noTargets,
  oddReport,
  oddTargets,
} from "../reports";

async function createTeam(typed: FormData): Promise<SaveResult> {
  "use server";
  await new Promise((done) => setTimeout(done, 300));
  if (typed.get("name") === "Signed out meanwhile") redirect("/fixtures/not-found");
  return typed.get("name") ? { ok: true } : { ok: false, fields: { name: "Enter a name." } };
}

const locationHead = (
  <PageHead
    title="Location Master"
    description="Locations and the areas inside them (the customer can rename both words). Each location has its own time zone; its reports use it."
    actions={
      <Button look="main" icon="plus">
        Add location
      </Button>
    }
  />
);

type Scene = Pick<FrameProps, "module" | "place" | "privateTimes" | "logsTime"> & {
  menu: "mon" | "settings" | "work";
  timer?: TimerNow;
  page: ReactNode;
};

const locationMaster = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Company"], title: "Location Master", link: "/set-locations" },
  page: (
    <>
      {locationHead}
      {state}
    </>
  ),
});

const demoCompany = "Demo Exports Private Limited";

const allDevices = (state: ReactNode, failed = false): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "All Devices", link: "/mon-all-devices" },
  page: (
    <>
      <AllDevicesHead subscription={failed ? undefined : demoSubscription} installer={demoCompany} />
      {state}
    </>
  ),
});

const oneDevice = (number: string, history = demoHistory(number), more: Partial<DevicePage> = {}): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: ["All Devices"], title: number, link: "/mon-all-devices" },
  page: (
    <OneDevice
      device={{ ...demoDevice(number), ...more }}
      logs={demoDeviceLogs(number)}
      history={history}
      when={demoNow}
      choices={demoChoices}
      requestSeats={<RequestSeats inBanner subscription={demoSubscription} />}
    />
  ),
});

const support = (until?: string): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "People"], title: "Support Access", link: "/set-support" },
  page: (
    <>
      <SupportHead />
      <SupportAccess until={until} />
    </>
  ),
});

const indianTime = { timeZone: "Asia/Kolkata", today: "2026-12-22" };
const connector = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Messages"], title: "AI Connector (MCP)", link: "/set-mcp" },
  page: (
    <>
      <ConnectorHead />
      {state}
    </>
  ),
});
const connectorOf = (connections: typeof demoAiLinks | null, activity = demoAiActivity) =>
  connector(
    <div className="stack">
      <ConnectorSettings
        {...{ connections, ...indianTime }}
        roles={demoAiRoles}
        people={connections?.length ?? 3}
        figures={connections && (connections.length ? demoFigures : noFigures)}
        hasOwn
        link={demoLink}
        mayChange
      />
      {connections && (
        <ActivityList
          everyone
          newest={activity}
          {...indianTime}
          assistants={connections.map(({ id, app, person }) => ({ id, name: `${app} of ${person}` }))}
        />
      )}
    </div>,
  );
const myAssistant = (changes: Partial<ComponentProps<typeof MyAssistant>> = {}): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "AI Assistant", link: "/me-ai" },
  page: (
    <MyAssistant
      isOn
      connections={demoAssistants}
      link={demoLink}
      activity={{ ...demoAiActivity, rows: demoAiActivity.rows.filter(({ app }) => app === "Claude") }}
      figures={demoFigures}
      allowed={demoAllowed}
      {...indianTime}
      {...changes}
    />
  ),
});
const allowing = (changes: Partial<ComponentProps<typeof AllowCard>> = {}): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Connect an AI assistant" },
  page: (
    <div className="card" style={{ maxWidth: 420 }}>
      <AllowCard
        app="Claude"
        person="Arjun Menon"
        role="Super Admin"
        company={demoCompany}
        refused={null}
        asked={{ app: "a", back: "https://ai.example/back", challenge: "c", state: null }}
        no="/fixtures/ai-allow"
        {...changes}
      />
    </div>
  ),
});

const people = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "People", link: "/mon-people" },
  page: (
    <>
      <PeopleHead
        actions={
          <>
            <DayPicker {...demoDay} />
            <DownloadButton name="people" title="People activity" asked={{ day: demoDay.day }} />
          </>
        }
      />
      {state}
    </>
  ),
});

const onePerson = (title: string, page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: ["People"], title, link: "/mon-people" },
  page,
});
const typing = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Typing and mouse", link: "/mon-input" },
  page: (
    <>
      <TypingHead actions={<PeriodPicker period={demoPeriod} today={demoDay.today} />} />
      {state}
    </>
  ),
});

const insights = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Anomalies and risk", link: "/mon-insights" },
  page: (
    <>
      <InsightsHead />
      {state}
    </>
  ),
});

const shots = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Screenshots", link: "/mon-shots" },
  page,
});
const shotsDay = (day: ShotsDay) => shots(<Shots {...day} {...demoDay} mayBlur mayRead mayExport mayRecordings />);
const shotsState = (state: ReactNode) =>
  shots(
    <>
      <PageHead title="Screenshots" />
      {state}
    </>,
  );

const recordings = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Recordings", link: "/mon-recordings" },
  page,
});
const recordingsList = (clips: Clips) =>
  recordings(
    <>
      <RecordingsHead kept="6 months" />
      <Recordings {...clips} page={1} today={demoDay.today} opensDevices opensRules mayExport />
    </>,
  );
const recordingsState = (state: ReactNode) =>
  recordings(
    <>
      <PageHead title="Recordings" />
      {state}
    </>,
  );

const screenText = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Screen text", link: "/mon-ocr" },
  page,
});
const textResults = (found: Found, sees = true) =>
  screenText(
    <>
      <ScreenTextHead />
      <div className="stack">
        <SearchBox words="shipping bill" />
        <TextResults
          {...found}
          words="shipping bill"
          page={1}
          today={demoDay.today}
          timeZone="Asia/Kolkata"
          opens={{ devices: sees, screenshots: sees, recordings: sees }}
        />
      </div>
    </>,
  );

const deliveryLog = (list: ComponentProps<typeof DeliveryLog>["list"]): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Messages"], title: "Template Master", link: "/set-templates" },
  page: (
    <>
      <PageHead title="Template Master" description={aboutTemplates(productWords, true)} />
      <TemplateTabs open="log" events={25} templates={5}>
        <DeliveryLog list={list} page={1} size={50} timeZone="Asia/Kolkata" />
      </TemplateTabs>
    </>
  ),
});

const printing = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Print jobs", link: "/mon-print" },
  page: (
    <>
      <PrintJobsHead />
      {page}
    </>
  ),
});
const printList = (prints: Prints) => printing(<PrintJobs {...prints} page={1} today={demoDay.today} />);

const reader = { today: demoDay.today, opens: { devices: true, company: true } };
const logPage = (title: string, link: string, head: ReactNode, page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title, link },
  page: (
    <>
      {head}
      {page}
    </>
  ),
});
const peripheralLogs = (peripherals: Peripherals | ReactNode) =>
  logPage(
    "Scans, USB and clipboard",
    "/mon-peripherals",
    <PeripheralsHead />,
    isData<Peripherals>(peripherals, "show") ? (
      <PeripheralLogs peripherals={peripherals} page={1} reader={reader} roleMaster={false} />
    ) : (
      peripherals
    ),
  );
const network = (log: Network, more: Partial<NetworkAsked> = {}) => {
  const asked: NetworkAsked = { show: "all", period: { key: "all", from: null, to: null }, ...more };
  return logPage(
    "Network",
    "/mon-network",
    <NetworkHead asked={asked} today={reader.today} />,
    <Connections log={log} asked={asked} page={1} reader={reader} />,
  );
};
const snapshots = (log: Log<Snapshot>, isOn = true) =>
  logPage(
    "Location snapshots", // words-ok: the name of a page
    "/mon-location",
    <LocationHead />,
    <Snapshots log={log} isOn={isOn} page={1} reader={reader} />,
  );
const failedSignIns = (log: Log<SignIns>) =>
  logPage("Failed sign-ins", "/mon-signins", <SignInsHead />, <FailedSignIns log={log} page={1} reader={reader} />);

const uninstall = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Uninstall requests", link: "/mon-uninstall" },
  page: (
    <>
      <UninstallHead />
      {page}
    </>
  ),
});
const alertsScene = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Alerts", link: "/mon-alerts" },
  page,
});
const alertList = (found: AlertsPage, tab: AlertTab = "new") =>
  alertsScene(
    <>
      <AlertsHead page={found} />
      <Alerts {...found} tab={tab} page={1} when={demoNow} />
    </>,
  );
const myAlerts = (alerts: MyAlert[]): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "My alerts and disputes", link: "/me-alerts" },
  page: (
    <>
      <MyAlertsHead />
      <MyAlerts found={alerts.length} alerts={alerts} page={1} when={demoNow} />
    </>
  ),
});
const alertRules = (rules: AlertRulesPage, maySetNotifications = true): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Monitoring"], title: "Alert Rules", link: "/mon-alertrules" },
  page: <AlertRules {...rules} maySetNotifications={maySetNotifications} />,
});
const rulesTrail = ["Settings", "Monitoring"];
const ruleList = (page: RulesPage | ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: rulesTrail, title: "Rules", link: "/mon-rules" },
  page: isData<RulesPage>(page, "rules") ? (
    <Rules page={page} timeZone="Asia/Kolkata" />
  ) : (
    <>
      <RulesHead />
      {page}
    </>
  ),
});
const oneRule = (page: RulePage): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Monitoring", "Rules"], title: "Rule", link: "/mon-rules" },
  page: <RuleEditor page={page} choices={{ places: [], teams: [], people: [] }} timeZone="Asia/Kolkata" />,
});
const profileList = (page: ProfilesPage | ReactNode, tools?: Tools, requests: AskedApp[] = []): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: rulesTrail, title: "Productivity Profiles", link: "/mon-profiles" },
  page: isData<ProfilesPage>(page, "profiles") ? (
    <Profiles page={page} requests={requests} tools={tools} timeZone="Asia/Kolkata" />
  ) : (
    <>
      <ProfilesHead />
      {page}
    </>
  ),
});
const oneProfile = (page: ProfilePage): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: [...rulesTrail, "Productivity Profiles"], title: "Profile", link: "/mon-profiles" },
  page: (
    <ProfileEditor
      page={page}
      choices={demoProfileChoices}
      others={demoOthers.filter(({ id }) => id !== page.profile?.id)}
      timeZone="Asia/Kolkata"
      rules={page.may_change ? "make" : "see"}
    />
  ),
});
const ruleMessage = (settings: EventSettings): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Messages", "Template Master"], title: "Template", link: "/set-templates" },
  page: <OneMessage settings={settings} company={demoCompany} channels={{ push: true, email: true, sms: false }} />,
});
const uninstallList = (requests: UninstallRequests, mayApprove = true) =>
  uninstall(<UninstallList {...requests} page={1} when={demoNow} mayApprove={mayApprove} />);

const summary = (page: Summary | ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Yesterday's summary", link: "/mon-home" },
  page: isData<Summary>(page, "rows") ? (
    <SummaryPage mayDownload summary={page} {...demoDay} page={1} />
  ) : (
    <>
      <SummaryHead day={demoDay.day} people={demoSummary.people} file={{}} />
      {page}
    </>
  ),
});
const reportList = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Standard reports", link: "/rep-list" },
  page: (
    <>
      <ReportListHead />
      {page}
    </>
  ),
});
const report = (answer: Answer | ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: ["Reports"], title: "Attendance", link: "/rep-list" },
  page: isData<Answer>(answer, "found") ? (
    <>
      <ReportHead name="attendance" filters={demoFilters} large={!!answer.large} schedule={demoSchedules} />
      <div className="stack">
        <ReportFilters name="attendance" filters={demoFilters} choices={demoReportChoices} today={demoDay.today} />
        <ReportRows name="attendance" answer={answer} filters={demoFilters} page={1} size={50} />
      </div>
    </>
  ) : (
    <>
      <ReportHead name="attendance" filters={demoFilters} />
      {answer}
    </>
  ),
});
const schedules = (list: SchedulesPage | ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Scheduled emails", link: "/rep-schedules" },
  page: isData<SchedulesPage>(list, "schedules") ? (
    <>
      <SchedulesHead {...list} />
      <ScheduleList {...list} />
    </>
  ) : (
    <>
      <SchedulesHead {...demoSchedules} />
      {list}
    </>
  ),
});
const importing = (first?: Step, state?: ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Data"], title: "Import from spreadsheet", link: "/set-import" },
  page: (
    <>
      <ImportHead />
      {state ?? <ImportSteps kinds={["users", "devices", "tasks", "apps"]} first={first} />}
    </>
  ),
});
const scorecard = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Weekly scorecard", link: "/rep-scorecard" },
  page: (
    <>
      <ScorecardHead week={demoScorecard.week} today={demoDay.today} />
      {page}
    </>
  ),
});
const targets = (list: TargetsPage | ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Targets", link: "/mon-targets" },
  page: isData<TargetsPage>(list, "goals") ? (
    <>
      <TargetsHead page={list} />
      <Targets list={list} today={demoDay.today} page={1} goals={1} />
    </>
  ) : (
    <>
      <TargetsHead page={demoTargets} />
      {list}
    </>
  ),
});
const board = (page: Board | ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Working now", link: "/mon-now" },
  page: isData<Board>(page, "places") ? (
    <WorkingNow board={page} page={1} timeZone="Asia/Kolkata" />
  ) : (
    <>
      <BoardHead actions={<Button icon="refresh">Refresh</Button>} />
      {page}
    </>
  ),
});
const byLocation = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "By location", link: "/mon-places" },
  page: (
    <>
      <PlacesHead />
      {page}
    </>
  ),
});
const onePlace = (page: OnePlace | ReactNode, title = "Head Office", link = "/loc-ho"): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: ["Places"], title, link: "/mon-places" },
  page: isData<OnePlace>(page, "areas") ? <PlacePage place={page} when={demoNow} page={1} path={link} /> : page,
});
const myDay = (page: Days | ReactNode): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: [], title: "My Day", link: "/me-day" },
  page: isData<Days>(page, "week") ? (
    <MyDay days={page} />
  ) : (
    <>
      <MyDayHead />
      {page}
    </>
  ),
});
function isData<Data extends object>(page: unknown, has: keyof Data): page is Data {
  return typeof page === "object" && page !== null && has in page;
}

const live = (page: ReactNode): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Live view", link: "/mon-live" },
  page,
});
const liveWall = (wall: Wall, open?: ReactNode) =>
  live(
    <>
      <LiveWall wall={wall} when={demoNow} page={1} />
      {open}
    </>,
  );

const personDay = (number: string) => {
  const person = demoPersonDay(number);
  return onePerson(
    person.name,
    <PersonDay opensShots mayDownload opensProfiles person={person} when={demoNow} {...demoDay} />,
  );
};

const projects = (state: ReactNode, failed = false): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: [], title: "Projects", link: "/work-projects" },
  page: (
    <>
      <ProjectsHead choices={failed ? undefined : workChoices} />
      {state}
    </>
  ),
});

const allTasks = (state: ReactNode, failed = false): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: [], title: "All tasks", link: "/work-tasks" },
  page: (
    <>
      <AllTasksHead choices={failed ? undefined : workChoices} />
      {state}
    </>
  ),
});

const project = (page: ReactNode, title = demoProject.name): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: ["Projects"], title, link: "/work-projects" },
  page,
});

const task = (page: ReactNode, title = demoTask.code): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: ["Tasks"], title, link: "/work-tasks" },
  page,
});

const tasksAs = (view: View, list: TasksPage, show: "all" | "mine" = "all") =>
  allTasks(<TaskViews list={list} look={{ view, show }} place={{ path: "/work-tasks" }} choices={workChoices} />);
const inProject = { look: { view: "board", show: "all" }, choices: workChoices, makesTemplates: true } as const;

const workPage = (title: string, link: string, page: ReactNode): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: [], title, link },
  page,
});
const recurring = (list?: RecurringPage, state?: ReactNode) =>
  workPage(
    "Recurring and checklists",
    "/work-recurring",
    <>
      <RecurringHead canRepeat={demoRecurring.can_repeat} />
      {state}
      {list && <RecurringList list={list} page={1} />}
    </>,
  );
const checksOf = (found: ChecksPage | undefined, show: Shown = "open", state?: ReactNode) => {
  const look = { ...demoDay, show, page: 1 };
  return workPage(
    "Task vs activity",
    "/work-check",
    <>
      <ChecksHead look={look} found={found} />
      {state ?? (found && <Checks look={look} found={found} timeZone="Asia/Kolkata" />)}
    </>,
  );
};
const estimatesOf = (list: EstimatesPage | undefined, state?: ReactNode) =>
  workPage(
    "Estimated vs actual",
    "/work-estimates",
    <>
      <EstimatesHead />
      {state ?? (list && <Estimates list={list} page={1} />)}
    </>,
  );
const clientsOf = (list: ClientsPage | undefined, state?: ReactNode) =>
  workPage(
    "Clients",
    "/work-clients",
    <>
      <ClientsHead start={(list ?? demoClients).may_edit ? demoClients : undefined} />
      {state ?? (list && <Clients list={list} page={1} archived={1} />)}
    </>,
  );
const ratesOf = (list: RatesPage | undefined, state?: ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: {
    trail: ["Settings", "Work"],
    title: "Rates and Currencies",
    link: "/work-rates",
  },
  page: (
    <>
      <RatesHead list={list ?? demoRates} />
      {state ?? (list && <Rates list={list} page={1} />)}
    </>
  ),
});
const budgetsOf = (list: BudgetsPage | undefined, state?: ReactNode) =>
  workPage(
    "Budgets",
    "/work-budgets",
    <>
      <BudgetsHead isTeam={list?.is_team} />
      {state ?? (list && <Budgets list={list} page={1} />)}
    </>,
  );
const untaggedOf = (list: UntaggedPage | undefined, state?: ReactNode) =>
  workPage(
    "Untagged time",
    "/work-untagged",
    <>
      <UntaggedHead look={{ ...demoDay, page: 1 }} />
      {state ?? (list && <Untagged look={{ ...demoDay, page: 1 }} list={list} timeZone="Asia/Kolkata" />)}
    </>,
  );
type SheetScene = { mine?: Sheet; list?: SheetsPage; tab?: SheetTab; one?: Sheet; state?: ReactNode };
const sheetsOf = ({ mine, list, tab = "approve", one, state }: SheetScene) => {
  const look = { week: "2026-12-14", today: demoDay.today, tab, page: 1 };
  return workPage(
    "Timesheets",
    "/work-timesheets",
    <>
      <TimesheetsHead look={look} measured={mine?.with_activity ?? true} file={!state} />
      {state ??
        (one ? (
          <OneSheet sheet={one} today={look.today} whose />
        ) : (
          <Timesheets look={look} mine={mine ?? null} list={list} />
        ))}
    </>,
  );
};
const reportsOf = (list: ReportsPage | undefined, state?: ReactNode) => {
  const look = { ...demoDay, page: 1 };
  return workPage(
    "Daily report",
    "/work-eod",
    <>
      <ReportsHead look={look} asks={list} />
      {state ?? (list && <Reports look={look} list={list} timeZone="Asia/Kolkata" />)}
    </>,
  );
};
const templates = (list?: TemplatesPage, state?: ReactNode) =>
  workPage(
    "Templates",
    "/work-projects",
    <>
      <TemplatesHead types={workChoices.types} />
      {state}
      {list && <TemplateList page={list} choices={workChoices} />}
    </>,
  );
const orgChart = (state: ReactNode) =>
  workPage(
    "Org chart and archive",
    "/work-org",
    <>
      <OrgHead />
      {state}
    </>,
  );
const ownFields = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: {
    trail: ["Settings", "Work"],
    title: "Fields, Task Types and Skills",
    link: "/work-fields",
  },
  page: (
    <>
      <FieldsHead />
      {state}
    </>
  ),
});

const workHome = (state: ReactNode, projects: number): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: [], title: "Work dashboard", link: "/work-home" },
  page: (
    <>
      <HomeHead projects={projects} choices={workChoices} />
      {state}
    </>
  ),
});

const myWork = (state: ReactNode, open: number): Scene => ({
  module: "work",
  menu: "work",
  place: { trail: [], title: "My Work", link: "/work-my" },
  page: (
    <>
      <MyWorkHead day="Tue 22 Dec" open={open} choices={workChoices} />
      {state}
    </>
  ),
});

const search = (words: string, results: SearchResults, rights = ["monitoring.view"]): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "Search" },
  page: (
    <>
      <SearchHead words={words} results={results} />
      <Results results={results} rights={rights} />
    </>
  ),
});

const scenes: Record<string, Scene> = {
  subscription: {
    module: "mon",
    menu: "settings",
    place: { trail: ["Settings", "Company"], title: "Subscription", link: "/set-subscription" },
    page: <SubscriptionPage subscription={demoSubscription} {...demoNow} />,
  },
  support: support(),
  "support-on": support("23 Dec 11:40"),
  "ai-connector": connectorOf(demoAiLinks),
  "ai-connector-admin": connectorOf(null),
  "ai-connector-empty": connectorOf([], noAiActivity),
  "ai-connector-odd": connectorOf(oddAiLinks, oddAiActivity),
  "ai-connector-loading": connector(<LoadingState />),
  "ai-connector-error": connector(<FailedState />),
  "ai-mine": myAssistant(),
  "ai-mine-off": myAssistant({ isOn: false, connections: [], activity: noAiActivity, figures: noFigures }),
  "ai-mine-new": myAssistant({ connections: [], activity: noAiActivity, figures: noFigures, allowed: littleAllowed }),
  "ai-mine-odd": myAssistant({ connections: oddAiLinks, activity: oddAiActivity }),
  "ai-allow": allowing(),
  "ai-allow-odd": allowing(oddAsks),
  "ai-allow-role": allowing({ refused: "role", role: "Employee" }),
  "ai-allow-switch": allowing({ refused: "switch" }),
  devices: allDevices(
    <DeviceList
      installer={demoCompany}
      list={demoDeviceList}
      show="all"
      page={1}
      when={demoNow}
      subscription={demoSubscription}
    />,
  ),
  "devices-loading": allDevices(<LoadingState />),
  "devices-empty": allDevices(
    <DeviceList installer={demoCompany} list={noDevices} show="all" page={1} when={demoNow} />,
  ),
  "devices-error": allDevices(<FailedState text="Couldn't load devices." />, true),
  "device-clock": oneDevice("DEV-010"),
  "device-offline": oneDevice("DEV-012"),
  "device-again": oneDevice("DEV-012", oldHistory("DEV-012")),
  "device-maybe": oneDevice("DEV-010", undefined, { maybe: "DEV-004" }),
  "device-before": oneDevice("DEV-012", undefined, {
    ...{ removedAt: "2026-12-20T15:30:00+05:30", installedAgain: true, isNow: "DEV-030" },
    ...{ person: null, personId: null, personNumber: null, use: null, ownership: null, mode: null },
  }),
  "device-stopped": oneDevice("DEV-016"),
  "device-multi": oneDevice("DEV-019"),
  "device-multi-own": oneDevice("DEV-018"),
  "device-shared": oneDevice("DEV-023"),
  "device-own": oneDevice("DEV-025"),
  "device-private": oneDevice("DEV-002", demoHistory("DEV-002"), privateLaptop),
  "device-unassigned": oneDevice("DEV-028"),
  "device-waiting": oneDevice("DEV-029"),
  insights: insights(<InsightsPage {...demoInsights} page={1} today={demoDay.today} />),
  "insights-crowded": insights(<InsightsPage {...crowdedInsights} page={1} today={demoDay.today} />),
  "insights-read": insights(<InsightsPage {...readInsights} page={1} today={demoDay.today} />),
  "insights-empty": insights(<InsightsPage {...noInsights} page={1} today={demoDay.today} />),
  "insights-allowed": insights(<InsightsPage {...allowedOnly} page={1} today={demoDay.today} />),
  "insights-loading": insights(<LoadingState />),
  "insights-error": insights(<FailedState text="Couldn't load this page." />),
  typing: typing(<TypingList {...demoTyped} period={demoPeriod} page={1} />),
  "typing-mouse-only": typing(<TypingList {...onlyClicked} period={demoPeriod} page={1} />),
  "typing-loading": typing(<LoadingState />),
  "typing-empty": typing(<TypingList {...nothingTyped} period={demoPeriod} page={1} />),
  "typing-error": typing(<FailedState text="Couldn't load input counts." />),
  people: people(<PeopleList {...demoPeople} {...demoDay} find="" page={1} />),
  "people-loading": people(<LoadingState />),
  "people-empty": people(
    <PeopleList hidden={0} monitored={0} found={0} people={[]} {...demoDay} find="" page={1} opensUsers />,
  ),
  "people-error": people(<FailedState text="Couldn't load people." />),
  "report-list": reportList(<ReportList reports={demoReportChoices.reports} />),
  "report-list-gone": reportList(<ReportList file="gone" reports={demoReportChoices.reports} />),
  "report-list-loading": reportList(<LoadingState />),
  "report-list-empty": reportList(<ReportList reports={[]} />),
  "report-list-error": reportList(<FailedState />),
  report: report(demoReport),
  "report-odd": report(oddReport),
  "report-large": report(largeReport),
  "report-loading": report(<LoadingState />),
  "report-empty": report(emptyReport),
  "report-error": report(<FailedState />),
  schedules: schedules(demoSchedules),
  "schedules-loading": schedules(<LoadingState />),
  "schedules-empty": schedules({ ...demoSchedules, schedules: [] }),
  "schedules-error": schedules(<FailedState />),
  import: importing(),
  "import-preview": importing(demoPreview),
  "import-good": importing(goodPreview),
  "import-refused": importing({
    at: "start",
    problem: 'This file has no column "Username". Download the template and keep its first row as it is.',
  }),
  "import-done": importing(demoImported),
  "import-loading": importing(undefined, <LoadingState />),
  scorecard: scorecard(<ScorecardRows card={demoScorecard} page={1} />),
  "scorecard-loading": scorecard(<LoadingState />),
  "scorecard-empty": scorecard(<ScorecardRows card={emptyScorecard} page={1} />),
  "scorecard-error": scorecard(<FailedState />),
  targets: targets(demoTargets),
  "targets-odd": targets(oddTargets),
  "targets-loading": targets(<LoadingState />),
  "targets-empty": targets(noTargets),
  "targets-error": targets(<FailedState />),
  summary: summary(demoSummary),
  "summary-odd": summary(oddSummary),
  "summary-loading": summary(<LoadingState />),
  "summary-empty": summary(noSummary),
  "summary-error": summary(<FailedState text="Couldn't load the summary." />),
  now: board(demoWorkingNow),
  "now-crowd": board(crowdNow),
  "now-loading": board(<LoadingState />),
  "now-empty": board(nobodyNow),
  "now-error": board(<FailedState text="Live board paused: reconnecting." />),
  places: byLocation(<Places places={demoPlaces} />),
  "places-empty": byLocation(<Places places={[]} />),
  "places-loading": byLocation(<LoadingState />),
  "places-error": byLocation(<FailedState />),
  place: onePlace(demoPlace),
  "place-area": onePlace(demoArea, "Sales", "/area-ho-sales"),
  "place-odd": onePlace(oddPlace),
  "place-loading": onePlace(<LoadingState />),
  "place-empty": onePlace(emptyPlace),
  "place-closed": onePlace(<NoAccess />),
  "place-error": onePlace(
    <>
      <PlaceHead place={demoPlace} title="Head Office" />
      <FailedState />
    </>,
  ),
  "my-day": myDay(demoMyDay),
  "my-day-loading": myDay(<LoadingState />),
  "my-day-empty": myDay(emptyMyDay),
  "my-day-error": myDay(<FailedState />),
  live: liveWall(demoWall),
  "live-odd": liveWall(oddWall),
  "live-empty": liveWall(noWall),
  "live-loading": live(
    <>
      <LiveHead />
      <LoadingState />
    </>,
  ),
  "live-error": live(
    <>
      <LiveHead />
      <FailedState text="Couldn't load the wall." />
    </>,
  ),
  "live-right": live(
    <>
      <PageHead title="Live view" description="Real video of a device screen, on demand." />
      <RightMissing right="live.start" roleMaster />
    </>,
  ),
  "live-one": liveWall(demoWall, <One device={demoFour[1]!} link={small} />),
  "live-failed": liveWall(demoWall, <One failed device={demoFour[1]!} link={small} />),
  "live-asks": liveWall(demoWall, <One asks failed device={demoFour[0]!} link={small} />),
  "live-screens": liveWall(demoWall, <One screen={0} device={demoFour[1]!} link={small} />),
  "live-four": liveWall(demoWall, <Four devices={demoFour} link={small} />),
  alerts: alertList(demoAlerts),
  "alerts-silenced": alertList(silencedAlerts),
  "alerts-disputes": alertList(demoDisputes, "disputes"),
  "alerts-disputes-odd": alertList(oddDisputes, "disputes"),
  "alerts-empty": alertList(noAlerts),
  "alerts-none-here": alertList({ ...demoAlerts, alerts: [] }, "resolved"),
  "alerts-loading": alertsScene(
    <>
      <AlertsHead />
      <LoadingState />
    </>,
  ),
  "alerts-one": alertList(oneAlert),
  "alerts-one-device": alertList(oneOfAPc),
  "alerts-one-disputed": alertList(oneDisputed),
  "alerts-one-resolved": alertList(oneResolved),
  "alerts-one-read": alertList(oneToRead),
  "my-alerts": myAlerts(demoMyAlerts),
  "my-alerts-odd": myAlerts(oddMyAlerts),
  "my-alerts-empty": myAlerts([]),
  "alert-rules": alertRules(demoAlertRules),
  "alert-rules-read": alertRules(readAlertRules, false),
  uninstall: uninstallList(demoUninstalls),
  "uninstall-mine": uninstallList(myUninstalls),
  "uninstall-odd": uninstallList(oddUninstalls, false),
  "uninstall-empty": uninstallList(noUninstalls),
  "uninstall-loading": uninstall(<LoadingState />),
  "uninstall-error": uninstall(<FailedState />),
  "screen-text": textResults(demoHits),
  "screen-text-odd": textResults(oddHits, false),
  "screen-text-some": textResults(someHits),
  "screen-text-empty": textResults(noHits),
  "screen-text-right": screenText(
    <>
      <PageHead title="Screen text" />
      <RightMissing right="screen_text.view" roleMaster />
    </>,
  ),
  prints: printList(demoPrints),
  "prints-odd": printList(oddPrints),
  "prints-empty": printList(noPrints),
  "prints-loading": printing(<LoadingState />),
  "prints-error": printing(<FailedState />),
  "prints-locked": printList(lockedPrints),
  peripherals: peripheralLogs(demoUsb),
  "peripherals-scans": peripheralLogs(demoScans),
  "peripherals-scans-odd": peripheralLogs(oddScans),
  "peripherals-clipboard": peripheralLogs(demoCopies),
  "peripherals-clipboard-off": peripheralLogs(noCopies),
  "peripherals-clipboard-odd": peripheralLogs(oddCopies),
  "peripherals-clipboard-locked": peripheralLogs(lockedCopies),
  "peripherals-empty": peripheralLogs(noUsb),
  "peripherals-loading": peripheralLogs(<LoadingState />),
  "peripherals-error": peripheralLogs(<FailedState />),
  network: network(demoConnections),
  "network-odd": network(oddConnections),
  "network-empty": network(noConnections),
  "network-one-device": network(noConnections, { show: "drop", device: "DEV-012" }),
  snapshots: snapshots(demoSnapshots),
  "snapshots-off": snapshots(noSnapshots, false),
  "snapshots-off-again": snapshots(demoSnapshots, false),
  "snapshots-empty": snapshots(noSnapshots),
  "sign-ins": failedSignIns(demoSignIns),
  "sign-ins-odd": failedSignIns(oddSignIns),
  "sign-ins-empty": failedSignIns(noSignIns),
  recordings: recordingsList(demoClips),
  "recordings-odd": recordingsList(oddClips),
  "recordings-empty": recordingsList(noClips),
  "recordings-loading": recordingsState(<LoadingState />),
  "recordings-error": recordingsState(<FailedState />),
  "recordings-right": recordingsState(<RightMissing right="recordings.view" roleMaster />),
  shots: shotsDay(demoShots),
  "shots-odd": shotsDay(oddShots),
  "shots-off": shotsDay(shotsOff),
  "shots-empty": shotsDay(noShots),
  "shots-loading": shotsState(<LoadingState />),
  "shots-error": shotsState(<FailedState />),
  "shots-right": shotsState(<RightMissing right="screenshots.view" roleMaster />),
  person: personDay("40128634"),
  "person-offline": personDay("40128782"),
  "person-error": onePerson(
    "Person",
    <>
      <PageHead back={backToPeople()} title="Person" />
      <FailedState text="Couldn't load this person's day." />
    </>,
  ),
  "not-found": {
    module: "mon",
    menu: "mon",
    place: { trail: [], title: "Not found" },
    page: <NotFound home="/mon-home" />,
  },
  teams: {
    module: "mon",
    menu: "settings",
    place: { trail: ["Settings", "People"], title: "Teams", link: "/set-teams" },
    page: <Teams create={createTeam} />,
  },
  work: workHome(<Home home={demoHome} choices={workChoices} />, demoHome.projects),
  "work-loading": workHome(<LoadingState />, demoHome.projects),
  "work-empty": workHome(<Home home={emptyHome} choices={workChoices} />, 0),
  "work-quiet": workHome(<Home home={quietHome} />, 0),
  "work-error": workHome(<FailedState text="Couldn't load the dashboard." />, demoHome.projects),
  mine: myWork(<MyTasks timeZone="Asia/Kolkata" mine={demoMine} tab="open" page={1} />, demoMine.counts.open),
  "mine-timer": {
    ...myWork(<MyTasks timeZone="Asia/Kolkata" mine={demoMine} tab="open" page={1} />, 7),
    timer: demoTimer,
  },
  "mine-private": {
    ...myWork(<MyTasks timeZone="Asia/Kolkata" mine={demoMine} tab="open" page={1} />, 7),
    timer: { ...demoTimer, timer: { ...demoTimer.timer, state: "private" } },
    privateTimes: [{ device: "DEV-031", since: "2026-12-22T08:35:00Z" }],
    logsTime: true,
  },
  "mine-stopped": {
    ...myWork(<MyTasks timeZone="Asia/Kolkata" mine={demoMine} tab="open" page={1} />, 7),
    timer: forgotten,
  },
  "mine-loading": myWork(<LoadingState />, demoMine.counts.open),
  "mine-empty": myWork(<MyTasks timeZone="Asia/Kolkata" mine={noWork} tab="open" page={1} />, 0),
  "mine-none": myWork(
    <MyTasks timeZone="Asia/Kolkata" mine={{ ...demoMine, found: 0, tasks: [] }} tab="watching" page={1} />,
    7,
  ),
  "mine-error": myWork(<FailedState />, demoMine.counts.open),
  search: search("ra", demoFound),
  "search-none": search("no such thing", nothingFound),
  "search-tasks": search("ra", { people: null, devices: null, tasks: demoFound.tasks }, []),
  projects: projects(<ProjectList list={demoProjects} page={1} today="2026-12-22" choices={workChoices} />),
  "projects-loading": projects(<LoadingState />),
  "projects-empty": projects(<ProjectList list={noProjects} page={1} today="2026-12-22" choices={workChoices} />),
  "projects-error": projects(<FailedState text="Couldn't load projects." />, true),
  tasks: tasksAs("list", demoTasks),
  "tasks-board": tasksAs("board", allDemoTasks),
  "tasks-table": tasksAs("table", demoTasks),
  "tasks-gantt": tasksAs("gantt", ganttTasks),
  "tasks-odd-board": tasksAs("board", oddTasks),
  "tasks-odd-gantt": tasksAs("gantt", oddTasks),
  "tasks-loading": allTasks(<LoadingState />),
  "tasks-empty": tasksAs("board", noTasks),
  "tasks-none-match": tasksAs("board", noTasks, "mine"),
  "tasks-error": allTasks(<FailedState text="Couldn't load tasks." />, true),
  project: project(
    <OneProject {...inProject} project={demoProject} budget={demoBudget} board="Booking" list={demoBoard} />,
  ),
  "project-empty": project(
    <OneProject {...inProject} project={newProject} budget={noBudget} board="Booking" list={noTasks} />,
  ),
  "project-archived": project(
    <OneProject
      {...inProject}
      project={{ ...demoProject, is_archived: true, may_add: false }}
      budget={overBudget}
      board="Booking"
      list={demoBoard}
    />,
  ),
  "project-error": project(
    <>
      <PageHead back={{ href: "/work-projects", label: "Projects" }} title="Project" />
      <FailedState text="Couldn't load this project." />
    </>,
    "Project",
  ),
  task: task(<OneTask task={demoTask} timeZone="Asia/Kolkata" choices={workChoices} />),
  "task-stopped": task(<OneTask task={stoppedTask} timeZone="Asia/Kolkata" choices={workChoices} />),
  "task-full": task(<OneTask task={fullTask} timeZone="Asia/Kolkata" choices={workChoices} />),
  "task-done": task(<OneTask task={doneTask} timeZone="Asia/Kolkata" />),
  "task-error": task(
    <>
      <PageHead back={{ href: "/work-tasks", label: "All tasks" }} title="Task" />
      <FailedState text="Couldn't load this task." />
    </>,
    "Task",
  ),
  checks: checksOf(demoChecks),
  "checks-all": checksOf(allChecks, "all"),
  "checks-loading": checksOf(undefined, "open", <LoadingState />),
  "checks-empty": checksOf(noChecks),
  "checks-no-list": checksOf(noLists),
  "checks-no-device": checksOf({ ...noChecks, has_devices: false }),
  "checks-error": checksOf(undefined, "open", <FailedState />),
  timesheets: sheetsOf({ list: demoSheets }),
  "timesheets-loading": sheetsOf({ state: <LoadingState /> }),
  "timesheets-empty": sheetsOf({ list: noSheets }),
  "timesheets-error": sheetsOf({ state: <FailedState /> }),
  "timesheets-mine": sheetsOf({ mine: demoSheet, tab: "mine" }),
  "timesheets-draft": sheetsOf({ mine: handSheet, tab: "mine" }),
  "timesheets-returned": sheetsOf({ mine: returnedSheet, list: demoSheets, tab: "mine" }),
  "timesheets-seen": sheetsOf({ list: seenSheets }),
  "timesheets-one": sheetsOf({ one: sheetToDecide }),
  reports: reportsOf(demoReports),
  "reports-loading": reportsOf(undefined, <LoadingState />),
  "reports-empty": reportsOf(noReports),
  "reports-error": reportsOf(undefined, <FailedState />),
  "reports-mine": reportsOf(myReports),
  "reports-full": reportsOf(fullReports),
  untagged: untaggedOf(demoUntagged),
  "untagged-loading": untaggedOf(undefined, <LoadingState />),
  "untagged-empty": untaggedOf(noUntagged),
  "untagged-error": untaggedOf(undefined, <FailedState />),
  "untagged-mine": untaggedOf(myUntagged),
  estimates: estimatesOf(demoEstimates),
  "estimates-loading": estimatesOf(undefined, <LoadingState />),
  "estimates-empty": estimatesOf(noEstimates),
  "estimates-error": estimatesOf(undefined, <FailedState />),
  "estimates-odd": estimatesOf(oddEstimates),
  clients: clientsOf(demoClients),
  "clients-loading": clientsOf(undefined, <LoadingState />),
  "clients-empty": clientsOf(noClients),
  "clients-error": clientsOf(undefined, <FailedState />),
  "clients-odd": clientsOf(oddClients),
  "delivery-log": deliveryLog(demoDeliveries),
  profiles: profileList(demoProfiles, demoTools, demoRequests),
  "profiles-loading": profileList(<LoadingState />),
  "profiles-empty": profileList(noProfiles, noTools),
  "profiles-error": profileList(<FailedState />),
  "profiles-odd": profileList(oddProfiles, oddTools, oddRequests()),
  "profiles-read": profileList(
    readProfiles,
    undefined,
    demoRequests.map((one) => ({ ...one, lists: null })),
  ),
  "profile-new": oneProfile(newDemoProfile),
  "profile-one": oneProfile(demoProfile),
  "profile-company": oneProfile(companyProfile),
  "profile-read": oneProfile(readProfile),
  "profile-odd": oneProfile(oddProfile),
  rules: ruleList(demoRules),
  "rules-loading": ruleList(<LoadingState />),
  "rules-empty": ruleList(noRules),
  "rules-error": ruleList(<FailedState />),
  "rules-odd": ruleList(oddRules),
  "rule-one": oneRule(demoRule(0)),
  "rule-word": oneRule(demoRule(1)),
  "rule-hours": oneRule(demoRule(2)),
  "rule-usb": oneRule(demoRule(3)),
  "rule-new": oneRule(newDemoRule),
  "rule-profile": oneRule(newProfileRule),
  "rule-profile-read": oneRule(profileRule),
  "rule-trial": oneRule(trialRule),
  "rule-blocks": oneRule(blockingRule),
  "rule-full": oneRule(fullRule),
  "rule-read": oneRule(demoRule(0, { may_change: false })),
  "rule-message": ruleMessage({
    key: "rule.RL-01",
    name: "Block shopping sites in work hours",
    is_new: true,
    on: { push: true, email: true, sms: false, push_employee: false },
    wording: {},
  }),
  "clients-read": clientsOf({ ...oddClients, may_edit: false }),
  rates: ratesOf(demoRates),
  "rates-loading": ratesOf(undefined, <LoadingState />),
  "rates-empty": ratesOf(noRates),
  "rates-error": ratesOf(undefined, <FailedState />),
  "rates-odd": ratesOf(oddRates),
  budgets: budgetsOf(demoBudgets),
  "budgets-loading": budgetsOf(undefined, <LoadingState />),
  "budgets-empty": budgetsOf(noBudgets),
  "budgets-error": budgetsOf(undefined, <FailedState />),
  "budgets-odd": budgetsOf(oddBudgets),
  recurring: recurring(demoRecurring),
  "recurring-loading": recurring(undefined, <LoadingState />),
  "recurring-empty": recurring(noRecurring),
  "recurring-error": recurring(undefined, <FailedState />),
  templates: templates(demoTemplates),
  "templates-loading": templates(undefined, <LoadingState />),
  "templates-empty": templates(noTemplates),
  "templates-error": templates(undefined, <FailedState />),
  org: orgChart(<OrgAndArchive people={demoOrg} archive={demoArchive} page={1} />),
  "org-loading": orgChart(<LoadingState />),
  "org-empty": orgChart(<OrgAndArchive people={[]} archive={noArchive} page={1} />),
  "org-error": orgChart(<FailedState />),
  fields: ownFields(<CompanyFields page={demoFields} />),
  "fields-loading": ownFields(<LoadingState />),
  "fields-empty": ownFields(<CompanyFields page={noFields} />),
  "fields-error": ownFields(<FailedState />),
  loading: locationMaster(<LoadingState />),
  empty: locationMaster(
    <EmptyState text="No locations yet. Add your first branch.">
      <Button look="main" small>
        Add location
      </Button>
    </EmptyState>,
  ),
  error: locationMaster(<FailedState />),
};

export const generateStaticParams = () => Object.keys(scenes).map((scene) => ({ scene }));

/** Made-up pages for the automatic tests. They are never built into the live site. */
export default async function FixturePage({ params }: { params: Promise<{ scene: string }> }) {
  const scene = scenes[(await params).scene];
  if (!scene) notFound();
  const { page, ...frame } = scene;
  return (
    <Suspense>
      <DemoFrame {...frame}>{page}</DemoFrame>
    </Suspense>
  );
}
