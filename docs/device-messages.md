# What the Windows program and the site say to each other

The program calls fourteen addresses under `/api/device/`. The examples that both sides' tests read are in `windows/messages/`: `messages.json` for joining, checking in and events (M1), and `captured-data.json` for a device that is set up (M2, M3, M5 to M7, M13, M16 and M17).

Every call but the first carries the device's own key: `Authorization: Bearer <device key>`.

## Answers

| Answer | Meaning | What the program does |
|---|---|---|
| 200 | Taken | Goes on. What the reply names as refused is never sent again |
| 400 | The message isn't right | Drops that message and writes it to its own log |
| 401 | The key is unknown or cancelled | Stops recording. The device belongs to no company now, so removing the program needs no approval |
| 413 | Over 1 MB | Sends it again in smaller batches |
| 429 | Too much at once | Keeps everything and tries again after 10 minutes, after 1 minute for `judge` |
| Anything else, or no answer | A fault on the way | Keeps everything and tries again later |

## `enrol`, once

The company's code, an id for this request, the device's name, the Windows version and the program's version, as in `messages.json`. From 0.1.12 on also `identity`, with the parts named under "Hardware" below. Whether the device is the company's own isn't known yet, so here the site only compares them and keeps nothing.

## `check-in`, each minute

| Part | What it is |
|---|---|
| `settingsVersion` | The number of the settings that the program holds, 0 for none |
| `programVersion` | Its own version |
| `pcClock` | The device's clock, not corrected |
| `account` | The Windows account that is in use now, or left out when nobody is signed in: `name` as Windows writes it (`DOMAIN\name` or `PC\name`), and `fingerprint` |
| `tellsOwner` | True: this program's notice can say whose device it is, see `owner` below. Programs up to 0.1.34 leave it out |
| `unsentSince` | The time of the oldest thing that the program still has to send, when it is more than 15 minutes old. Left out otherwise. One device shows it as "Offline store" |

**Fingerprint of an account:** SHA-256 of the account's Windows security number (the SID, as text, UTF-8), 64 small letters and digits. The SID itself is never sent. It stays the same when the account is renamed.

On a device with private accounts (an employee's own, or a company's on which only selected accounts are monitored) the site forgets every account that isn't a selected one. A work account is recognised by its name (the part after `\`, in any capitals) the first time it checks in, and by its fingerprint from then on.

### Waking the device

`wakeChannel` in the reply is the name of a public channel on Supabase Realtime, which only this device and DayDesk know. `wakeAddress` is where to listen: Realtime's own address with the site's publishable key, which every browser page of DayDesk has too. The program keeps neither on the disk and writes neither in its log. When the event `check-in` arrives it checks in at once, and it does nothing else: the message is always empty, and what stands in it is never read. A stranger who found the name could only make the device check in, so it does so at most once every 2 seconds. A wake-up that comes sooner is put off to the end of those 2 seconds and never dropped, because something new may have been asked after the last check-in. When the channel is down, the check-in of each minute covers it. The name changes with the device's key.

### Settings in the reply

`settings` is empty when nothing changed. While a device is Unassigned or waits for a seat it holds only `version` and `"record": false`: capture nothing.

| Part | What it is |
|---|---|
| `record` | False: capture nothing on this device |
| `idleAfterMinutes` | For the program's own prompts. The site itself works out which minutes are idle. Empty: ask nothing, because no answer would be taken |
| `company` | The customer's own name, for the monitoring notice. The program never has a company name built in |
| `noticeVersion` | The number of the notice's text. An account that has not confirmed this number sees the notice before anything is captured. 1 for programs before 0.1.12, 2 from then on, because the new text also names `uuid` and the parts of `identity`, see "Hardware" |
| `clipboard` | Whether the company logs what is copied. False: read nothing of the clipboard |
| `privateMinutes` | How much Private time a day the company allows, for the window about it. More than this tells the manager and never ends it |
| `wholePcSignals` | False on a device with private accounts: capture nothing that isn't tied to one Windows account, such as printing, scans, USB, network or failed sign-ins |
| `owner` | `company` on a company's device with private accounts, otherwise left out. Without it, `wholePcSignals` false means that the device is the employee's own. It decides which of the three notices is shown, and whether the hardware is sent. A program that doesn't send `tellsOwner` would show the wrong notice, so such a device gets `record` false until it has a newer one |
| `accounts` | What to do in each account that is named here. A `fingerprint` that is empty belongs to a work account that hasn't checked in yet; compare its name |
| `otherAccounts` | What to do in every other account |

For an account: `record` (false: capture nothing there), `mode` (`interactive` shows prompts; `background` shows none, but the program stays listed in Windows and the notice is still shown once), `privateTime` (whether to offer the Private time button), `screenshots` and `rules`.

`screenshots` is how to take them in that account, already worked out from the Capture Settings: `everyMinutes` (1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 150, 180, 210 or 240) and `blur` (true: blur each picture on the device, before it is kept or sent). It is `null` when screenshots are off, and left out where `record` is false. Either way, take none.

### Rules in the settings

`rules` is a list in `accounts` and `otherAccounts`, left out when there is none. It holds only the rules that this device has to watch for in that account: the site has worked out whom each covers. A change comes as new `settings` at the next check-in. With nobody signed in to Windows, the rules of `otherAccounts` count. The site judges the other kinds itself (late or early, Private time, silent, someone else at the device, DayDesk stopped).

| Part | What it is |
|---|---|
| `id` | The rule. It goes back with each time that it fires |
| `type` | `web`, `profile`, `word`, `idle`, `hours`, `usb`, `signin` or `clip`, see the next table |
| `during`, `outside` | Working hours, as a list of `days` (Monday is 1), `from` and `to` (`HH:MM`). The rule counts only inside one of them, or only outside all of them. When `to` is earlier than `from`, they end on the next day |
| `days` | The rule counts only on these days |
| `zone` | The time zone of `during`, `outside`, `days`, of the hours of an `hours` rule and of the midnight at which a block ends, such as `Asia/Kolkata` |
| `until` | The moment at which the rule is over |
| `noTimer` | The rule counts only while the last check-in said `timerRunning: false` |
| `whenApp` | The rule counts only while this is in front: `sites` or `app`, as for `web` |
| `do` | What the device does, see below. It can be empty: then the device only says that the rule fired |

All parts from `during` to `whenApp` that are there must hold at the same time.

| `type` | Its parts | It fires when |
|---|---|---|
| `web` | `minutes` (0 to 720), and `sites` (a list) or `app` | One of the sites, or the app, was in front for that many minutes in a row. A pause of less than 30 seconds doesn't break the row. 0 is at once. A site counts with everything under it: `shop.example` is also `www.shop.example`. An app is meant when its name contains `app`, in any capitals |
| `profile` | `minutes` (0 to 720) | One and the same app or site that the productivity profile there holds back was in front for that many minutes in a row. Each name counts by itself, and only that one is then closed or asked about until midnight, see "What a profile says" below. Only from 0.2.0 on, and only while the rule blocks or asks: otherwise the site judges it itself, from `apps` |
| `word` | `words`, `in` (a list, each with `sites` or `app` as for `web`; left out for any) | The words, exactly as they stand and in any capitals, are in the window in front. The program reads that window with Windows' own text reader every few seconds, whether screenshots are on or not, and keeps nothing of what it read |
| `idle` | `minutes` | That many minutes passed without input, once for each pause |
| `hours` | `from`, `to` | There is input inside these hours, once between each `from` and the `to` after it |
| `usb` | `kinds`: `storage`, `printing`, `scanning` | One of them is used |
| `signin` | `tries`, `minutes` | So many sign-ins failed within so many minutes |
| `clip` | `words` | Text is copied that has the words in it, exactly as they stand and in any capitals. Only while the setting `clipboard` is true |

A rule that has fired fires again only after what it watches for was over. Nothing fires during Private time.

`do` says what happens on the device: `screenshot: true` (one, of each screen), `screenshots` (one each minute, for so many minutes), `record` (a clip of so many minutes, of the screen with the window in front), `warn: true` (Interactive mode only: the warning window of 03-screens.md section 12), `block: true` (with `web` and `profile` only, see "Blocking a site or an app"), `ask: true` (with `profile` only, see "What a profile says") and `lock: true` (locks Windows). Everything else that a rule does, such as telling people or noting where the device is, is the site's work.

**A `word` rule** starts its clip half a minute before the word was read, when the program still holds that. The words themselves are never sent.

### Blocking a site or an app

A `web` rule with `block: true` keeps its sites or its app closed, in both modes, also without internet:

- **When.** With `minutes: 0` they never open. With more minutes they are closed when the rule fires, and stay closed until midnight in `zone`, by the corrected time. When a condition of the rule no longer holds, or the rule goes, they open again at once.
- **Where.** Only in the Windows account that the rule is for, by acting on the browser or the app that is open. Never with a setting of the whole device, such as its hosts file, its firewall or a browser's policies: others use the same device, and nothing may stay behind when the rule goes, the program stops or it is removed.
- **A site, `interactive`:** the tab goes to `/blocked?site=` with the name of the site, at the same address as these messages (`https://monitor.daydesk.in/blocked?site=movies.example`). It says that the company blocks the site, and names DayDesk. Without internet the program shows a page of its own with the same words.
- **An app, `interactive`:** it is asked to close, and a small window says "This app is blocked by your company." and names DayDesk.
- **`background`:** the site doesn't open, or the app is asked to close, and nothing is shown.
- **An app is never ended by force,** because work could be lost. It gets the same request as from the X of its window, so its own question about unsaved work can be answered. When it is still open after 60 seconds, that is `failed`, and the program asks again only when the app comes to the front again. Only apps with a window of their own count, never services.
- **Never blocked,** whatever a rule says: DayDesk's own sites and program, and the parts of Windows itself (such as its desktop, Settings, Task Manager and sign-in).
- **What can't be held back.** Some browsers can't, and some don't tell which site is open. The program never weakens the security of a browser or of Windows for this. The site then opens, `ruleFires` says so, and people are told at once.
- **Private time.** What is blocked stays blocked: the program compares the name of the site or app in memory, and keeps and sends nothing of it, not even that it was tried. A rule with minutes doesn't count them then.

Each try is one of the `ruleFires`, at most one a minute for each rule (for a `profile` rule: for each app or site), and its `block` says how it went.

### What a profile says

A profile can hold thousands of names, and its owner changes it at any time. So a rule of the type `profile` doesn't bring them: the program asks for each app and site once, at `/api/device/judge`, and keeps the answer.

**When.** An app or a site comes to the front that has no kept answer, while a `profile` rule counts there: ask at once, with everything else that waits to be asked. Never in Private time, not for Windows' own parts, DayDesk or a browser that shows no site, and at most once every 2 seconds. While the answer is on its way, or without internet, it stays open. In Private time the kept answers go on to block, as under "Blocking a site or an app", but no window comes, nothing is asked and nothing is sent. The site answers with an empty `version` then: keep what you have.

| Part | What it is |
|---|---|
| `account` | The fingerprint of the account in use |
| `items` | At most 100, each with `app` (named as in `apps`) or `site` (the name of the site, without its page) |

The reply has `version` and `answers`. Each answer has `rule` (the `id`), `app` or `site` as the site knows it (a site without `www.`), `answer`, and `state` when it was asked for before (`waiting` or `declined`). What has no answer for a rule is fine, and so is what someone asked for and still waits for, when it wasn't blocked before: it stays open until someone answers.

| `answer` | What the program does when the rule fires |
|---|---|
| `block` | Keeps it closed as under "Blocking a site or an app". When the rule has `ask: true` it also shows the window "Not on your profile", with "Ask for it" and "OK" |
| `ask` | Leaves it open. When the rule has `ask: true` it shows the window, with "Ask for it" and "Close it". "Close it" closes it as under "Blocking a site or an app". Once the window was answered, it doesn't come again until that app or site was closed. A site counts as closed when "Close it" closed it, when its browser window is gone, or when it wasn't in front for 10 minutes: nobody can see that a tab was closed |

- **`profileVersion`** in the reply of `check-in` is there only while a `profile` rule is in the settings. When it isn't the `version` that the kept answers came with, throw them away and ask again about what is in front. Someone who allows a request also wakes the device, so it opens within seconds.
- **What is kept** belongs to one account and is kept as the rest of what waits on the device is. At most 2,000 names, the oldest go first. Without internet the kept answers hold.
- **Each firing** is one of the `ruleFires`, with `what` as the answer named it, `site: true` for a site, and `block`: `done`, `again`, `failed` or `unseen` as for `web`, or `ask` when it was left open. It is sent in Background mode too, where no window comes.
- **"Ask for it"** goes in `ruleAnswers` with `ask: true`, and with `site: true` for a site: `fire` names the firing, and `note` is what was typed. Sending the same one twice asks once. The site refuses it in Background mode, when it doesn't know that firing, and after 50 a day from one device.
- **`ask` is left out** of `do` for someone in Background mode. On a shared device it is there although its `mode` is `background`, because the window is about the computer and not about a person. It is the only window that comes there, and it says "this computer" instead of "your".

### Commands in the reply

`commands` is a list of what to do now besides the settings. It is left out when there is nothing. The site says it again at each check-in until it is done, so the program does each one once.

`timerRunning` stands beside it, only for a device with a rule that has `noTimer`: whether the person's task timer runs now.

| Command | Parts | What the program does |
|---|---|---|
| `update` | `version`, `sha256` | Gets that version of the program and installs it, only when the file's SHA-256 is the same, see "`update-link`" below. It is done when a check-in carries that `programVersion` |
| `record` | `id`, `screen`, `seconds`, `stop` | Makes one clip of that screen, `seconds` long from the moment it starts, and sends it with `clip-link`. It comes again at each check-in until the clip should be over, and `seconds` can have become more or less: the clip that is running gets longer or shorter. With `stop: true` it ends at once, and what there is so far is sent |
| `live_start` | `id`, `video`, `screen`, `seconds`, and for video `sound`, `offerNo`, `offer`, `servers` | Shows that screen to someone who watches it now, see "Live view" below |
| `capture_now` | `id`, `screen` | Takes a screenshot of that screen now and sends it with `upload-link`, with this `id` and the `reason` `on_demand`. It comes for 3 minutes, or until the picture is there |
| `alert` | `id`, `at`, `title`, `text` | Shows this alert to the Interactive person who is at the device, see "Alerts and the idle question" below |
| `rule` | `id`, `type`, `do` | Does what a rule says that the site judged, see "When a rule fired" below |
| `uninstall` | `id` | The removal with that `id` was approved on the site. Removes the program as under "Removing the program" |

A device hears of an update only when it is that device's turn: 5% of the devices first, all of them after a clean day. A device that was told an hour ago and hasn't checked in since the first 10 minutes counts as silent, and too many of those stop the update for everyone. So the program checks in as soon as it runs again. It leaves a command that it doesn't know alone.

## `upload-batch`, every 5 minutes, and earlier for an event

All parts but `batchId` and `events` may be left out. At most 120 batches an hour are taken from one device.

| Part | At most | What it is |
|---|---|---|
| `batchId` | | An id of its own for the batch |
| `events` | 500 | `id`, `kind` (only `tamper` today), `at`, and `how`: `stopped`, or `blocked` when an antivirus or a firewall held the program back. Left out means `stopped` |
| `minutes` | 1,500 | One for each minute that is over |
| `apps` | 1,000 | What was in front, and when |
| `hardware` | | At the first upload after a start, when it changes, and when a check-in says `record: true` for the first time. Before the device is set up it isn't kept |
| `notices` | 50 | Each monitoring notice that was confirmed |
| `prints` | 500 | Each print job. At most 2,000 an hour from one device |
| `usb`, `scans`, `clipboard`, `network`, `signIns`, `privateTimes` | 500 each | What happened on the device, see "The other logs". At most 2,000 an hour from one device, all six together |
| `disputes`, `idleAnswers` | 50, 100 | What an Interactive person said on the device, see "Alerts and the idle question" |
| `ruleFires`, `ruleAnswers` | 100 each | What rules did, see "When a rule fired" |
| `steadyInput` | 50 | Input that is too regular to come from a hand, see "Input that is too regular" |

**Times** are server time: the program corrects its own clock with the `serverTime` of the last check-in. A minute or an app older than 10 days, or in the future, is refused. So is what comes after 10,000 apps from one device in a day.

**Sending again is safe.** Something that arrives twice is saved once, as it was the first time. So send a minute only when it is over.

**The reply** names what can't be saved: `refused` has ids (of events, apps, notices, print jobs and the other logs), and `refusedMinutes` has the `at` of minutes, as it was sent. It is left out when it is empty. The site refuses what happened while the device wasn't set up, in a private account, or for a person who isn't monitored.

### A minute

| Part | What it is |
|---|---|
| `at` | Its start |
| `account` | The fingerprint of the account in use |
| `state` | `active`: signed in and unlocked, with or without input. `locked`: the screen was locked for most of it. `private`: Private time was on for any part of it |
| `keys`, `clicks` | How many. Never which keys |
| `mouse` | Whether the mouse moved or was clicked |

No row for a minute in which nobody was signed in, or in which the device was off or asleep. The program doesn't say `idle`: the site counts minutes in a row without input.

### An app

| Part | What it is |
|---|---|
| `id` | An id of its own, the same each time it is sent |
| `account` | As above |
| `from`, `to` | An hour at most. What is still in front is cut at each upload, and goes on as a new piece |
| `app` | The program's name as people know it, such as `Microsoft Excel` (its file description; the file's name without `.exe` if it has none) |
| `title` | The window's title. Left out for a private or incognito window |
| `address` | For a browser: the address, as whole as Windows gives it. In a private window too, when Windows gives it |
| `privateWindow` | True for a private or incognito window |

Nothing is noted while the screen is locked or during Private time. The site drops a name and password written into an address, and keeps no address that isn't a website.

### Hardware

`windows` (such as `Windows 11 Pro 23H2`), `make`, `model`, `processor`, `memoryMb`, `disks` (`gb`, `kind`), `graphics`, `displays` (`inches`, `width`, `height`). On an employee's own device send only `windows`; the site keeps nothing else. On a company's device with private accounts send all of it, but only while a selected account is in use.

From 0.1.12 on also:

| Part | What it is |
|---|---|
| `form` | What kind of device it is: `desktop`, `mini`, `all_in_one`, `laptop`, `tablet`, `server` or `virtual`. Left out when Windows doesn't say |
| `uuid` | The device's own number (UUID) as its firmware gives it, 36 characters in capitals with dashes. One device shows it. Left out when it has none or a filler such as all zeros |
| `identity` | Fingerprints (SHA-256, 64 small letters and digits) of what the maker gave this device: `system` (the UUID), `board` (the serial number of the main board), `serial` (the device's own) and `network` (the permanent address of its built-in network card, never a random one or that of an adapter). Each is left out when it is empty or one that many devices share, such as "To be filled by O.E.M." |

With `identity` the site knows a device again after Windows was reset and DayDesk installed once more, and gives it the device ID that it had. Two or more parts that are the same and none that differs: it is that device. Fewer, or some that differ, and only one device that it can be: an Admin is asked on One device. When it could be several, or when that device is in contact, it is another device. Once a device has its device ID, a single part that reads differently changes nothing, so send only what was really read. Nothing is left on the device when DayDesk is removed.

The site compares only devices of one customer, and it keeps each fingerprint mixed with the customer's own id, so the same device at two customers can't be matched. It learns only from a program that sent `identity` at least once before the reset.

### A notice

`id`, `account`, `version` (the `noticeVersion` that was shown) and `at` (when the person confirmed it).

### A print job

| Part | What it is |
|---|---|
| `id` | An id of its own, the same each time it is sent |
| `at` | When it was sent to the printer |
| `account` | The fingerprint of the account that printed |
| `document` | The document's name as Windows shows it, at most 300 characters. Left out when it has none |
| `printer` | The printer's name |
| `pages`, `copies` | Whole numbers from 1 |
| `colour` | True when it was printed in colour |
| `app` | The program it was printed from, named as in `apps` |
| `pageImages` | True when this printer's driver lets the program make an image of each page. False is shown on the site as "Page image not available for this printer." |

Printing belongs to the whole device, so nothing is sent from a device with private accounts, and nothing from Private time. The site refuses both. It also throws a print job away, with its page images, when a minute sent later says that it was Private time.

### The other logs

Every entry has an `id` of its own, the same each time it is sent, and `account`, the fingerprint of the account in use. `at` is when it happened. Names are cut at 120 characters. An empty character (U+0000) and half of a character are mended, and don't lose the rest of the batch.

| List | Its parts besides `id` and `account` |
|---|---|
| `usb` | `at`, `device` (storage with its size, such as `SanDisk Ultra 64 GB`, and anything else with what it is, such as `Galaxy A52 (phone or camera)`), `event`: `plugged_in` or `removed`. Never what is on it, nor a name that a person gave to it. Until version 0.1.11 storage only |
| `scans` | `at`, `scanner`, `app` (as in `apps`), `file` (its name without the folder, at most 300 characters). The last two are left out when they aren't known |
| `clipboard` | `at`, and `text` (the first 1,000 characters) or `image: true` for a picture, which itself is never sent |
| `network` | `from`, `to`, `kind`: `wifi`, `cable` or `drop`, and `name` of the network. A `drop` is a time without internet: it has no name, and is sent when it is over |
| `signIns` | `at`, `name`: the Windows account that someone failed to sign in to. `account` is left out when nobody was signed in |
| `privateTimes` | `from`, `to`. Nothing else is said about it |

**The monitoring notice names all of this**, whether the company has the clipboard log and location snapshots on or not, so that nobody is recorded in a way that they weren't told of (DC-3 in 06-build-plan.md).

**What goes on** (a connection or a Private time) is sent when it begins, without `to`, and once more with the same `id` and its `to` when it ends. After a restart the program ends a connection that was open, at the last moment that it knows of. A connection that goes on after Private time is sent as a new one, with a new `id`, that begins with the first full minute after Private time: the site refuses what begins in a minute with some Private time in it.

**The clipboard** is read only while the setting `clipboard` is true. Leave out what an app marks as not to be recorded, as password managers do (`ExcludeClipboardContentFromMonitorProcessing`, `CanIncludeInClipboardHistory` 0). The site refuses anything copied before the company switched it on. On a device with private accounts this is the only one of the first five lists that is sent, and only from the work account.

**A failed sign-in** is sent with `name` only when the device knows an account of that name. People type passwords into the name's box, so an unknown name is left out, and the site shows "Unknown account". On a shared device the site refuses them all.

**Private time** starts and ends only when the person says so. It never ends by itself, not after the limit and not after a restart. While it is on, the program captures nothing at all, keeps nothing for later, and marks each minute `private`. The site refuses entries of the first five lists that happened in a private minute, or between the `from` and `to` of a Private time, and throws away those that came before it knew.

**Where a device is** needs nothing from the program. While the company has location snapshots on, the site looks at the network that an upload comes from, at the first active minute of a day and every 4 hours after it. An upload that comes more than 15 minutes late is noted without a place.

### Alerts and the idle question, only in Interactive mode

In Background mode the program shows none of this and sends none of it. The site then sends no `alert`, and refuses a dispute or an answer.

**Alert on your account.** The command `alert` holds an alert about the person who is at the device now. The program shows `title` in bold and `text` after it, with the box and the buttons of 03-screens.md section 12, once for each `id`. It comes for 10 minutes, at most 5 at a time, and only while that person's Windows account is in front. On a device of one person's own nothing comes while a second Windows account was used there in the last 7 days, because the site can't know whose is whose. The site writes the words, in the company's own terms and the person's time zone. If the account changes before the window was shown, throw the command away: the site keeps every alert under "My alerts and disputes".

**Send dispute** goes with the next `upload-batch`, which is sent at once, in `disputes`:

| Part | What it is |
|---|---|
| `id` | An id of its own, the same each time it is sent |
| `account` | The fingerprint of the account in use |
| `alert` | The `id` of the alert |
| `comment` | What the person wrote: 1 to 500 characters |

An alert can be disputed once, here or on the site. At most 50 in a batch. A dispute, like an answer to the idle question, is refused when no alert would be shown there either. A dispute is also refused when the alert isn't about the person who is at the device, or was disputed before with other words. Then say: "This alert was disputed already. See My alerts on the site."

**The idle question** comes when someone is back at the device after `idleAfterMinutes` or more without input, and only for a time in which the same account was in front. Not after Private time, and not while the screen is still locked. "Skip" sends nothing. "Save" sends `idleAnswers`:

| Part | What it is |
|---|---|
| `id` | An id of its own, the same each time it is sent |
| `account` | The fingerprint of the account in use |
| `from`, `to` | When the device was idle, a day at most |
| `answer` | `meeting`, `phone_call`, `break` or `away` (Away from desk for work) |
| `note` | At most 200 characters. Left out when it is empty |

The manager sees the answer on that person's day. It changes no figure: idle stays idle. At most 100 in a batch, and 500 an hour from one device. The site refuses one that began in Private time.

### When a rule fired

The program does its part at once, also without internet, and says so in the next `upload-batch`, which is sent at once, in `ruleFires`:

| Part | What it is |
|---|---|
| `id` | An id of its own, the same each time it is sent. The pictures and the clip name it as `fire` |
| `rule` | The `id` of the rule |
| `account` | The fingerprint of the account in use |
| `at` | When it fired |
| `what` | For `web` and `profile` the site or the app that it was, for `usb` the device. Left out otherwise: a word that was seen or copied is never sent |
| `site` | For `profile` only: true when `what` is a site |
| `block` | For each firing of a rule with `block`, and of each `profile` rule. `done`: it didn't open, or was closed now. `again`: a rule with minutes closed it before, and it was tried again. `failed`: it couldn't be blocked, so it is open. `unseen`: see below. Without it the site takes the firing for `failed` |

**`unseen`** is for a rule with `block` and `sites`, never for one about an app. It says that a browser that doesn't tell which site is open came to the front, or a VPN app from the program's own short list. That list has well-known VPNs for home use, not the ones that companies use for work, nor the one of Windows. `what` is then the app's name as people know it, at most 60 characters, never the title of its window. It is sent once until that app was closed, and for the first such rule only.

At most 100 in a batch, and 300 an hour from one device. After that the whole batch gets 429, so send them in a batch without anything else: then only they wait. The site refuses one that can't be right: the rule doesn't cover that person, it was off or over, or it was Private time. Several within 10 minutes are one alert.

**"This is for work"** on the warning goes in `ruleAnswers`: `id`, `account`, `fire` (the `id` above) and `note` (at most 200 characters, left out when it is empty). At most 100 in a batch. The alert then says so.

**What the site judged** comes as the command `rule`: `id`, `type` and `do`. The program does what `do` says, once for each `id`, and names that `id` as `fire`. It comes for 10 minutes. It sends no `ruleFires` for it. During Private time it takes no picture and no clip for it, and does only `warn` and `lock`.

### Input that is too regular

A small program or a gadget can move the mouse at a fixed pace, so that a device looks busy. The program notices the pace, never what was typed or clicked. While moves or clicks keep coming with **the same gap, within 0.2 second, and no key is pressed**, it remembers when that began. After 30 minutes it sends an entry in `steadyInput`, once more with the same `id` and a later `to` in each upload while it goes on, and a last time when it ends.

| Part | What it is |
|---|---|
| `id` | An id of its own, the same each time it is sent |
| `account` | The fingerprint of the account in use |
| `from`, `to` | The first and the last such input so far: 30 minutes at least, a day at most |
| `gap` | The usual gap in seconds, with one decimal: from 1 to 600 for moves, from 0.1 to 600 for clicks. Moves less than a second apart are one move, as a hand makes them. Clicks faster than every 0.1 second are sent as 0.1 |
| `input` | `moves` or `clicks` |
| `app` | The program that was in front for most of it, named as in `apps` |
| `tool` | A program that was running and is known to move or click by itself: its name has one of the parts in `windows/messages/input-tools.json` in it, in small or capital letters. Left out when none was. No other running program is named |

It ends at a key press, at a gap that differs by more than 0.2 second, at a lock and when Private time begins. Input that Windows marks as made by a program (`LLMHF_INJECTED`) counts like any other, because remote support makes it too.

The site makes a flag of it for a person to look at (Anomalies and risk). Nothing happens on the device, and nobody's hours change. An accessibility tool can be allowed on the site; the program sends its input all the same. The site refuses what is shorter, what overlaps another entry, what falls in Private time or in a minute with key presses, and what comes from a shared device, where nobody knows whose it is. When the minutes with key presses come later, the flag goes.

The monitoring notice names this (DC-3), in both modes: input that is too regular to come from a person, and typing, clicks or hours that are unlike what is usual for that person.

## `upload-link` and `media-done`, for each screenshot

Pictures don't go through the site. For each one the program:

1. asks `upload-link` for two links;
2. sends the picture and its small copy straight to the file store, with a `PUT` each and the header `Content-Type: image/webp`. The links work for 5 minutes, and only for files of exactly the sizes that were named;
3. says `media-done`. Only then does the screenshot exist on the site.

After 1,500 links within an hour a device gets no more for 10 minutes, and the answer is 429.

| Part of `upload-link` | What it is |
|---|---|
| `id` | An id of its own, the same each time this picture is sent. All screens of one moment have different ids |
| `kind` | `screenshot` |
| `at` | When it was taken, in server time. Older than 10 days or in the future is refused |
| `account` | The fingerprint of the account in use |
| `screen` | The number of the screen, from 1 to 16. The main screen is 1 |
| `bytes`, `smallBytes` | The exact sizes. At most 10,000,000 and 200,000 |
| `blurred` | Whether the device blurred it, because its settings say so. Both files are then blurred |
| `reason` | `schedule`, `rule` or `on_demand`. The last one is taken only with the `id` of a `capture_now` command, of the screen it named, at most 5 minutes after it was asked for, and while the same person is there. `rule` only with `fire` |
| `fire` | For `rule`: the `id` of the time that the rule fired, which has to arrive first. One picture of each screen, or one each minute for as long as the rule says |

Both files are WebP (04-architecture.md section 21). The longest side of the picture is at most 1,920 pixels, at about 150 KB, and the small one is 320 pixels wide.

**The reply** is `done: false` with `type`, `picture` and `small`, or only `done: true` when this picture is already there. Asking again gives links to the same places, so the program can go on where it stopped. What the last request said is what counts.

| Part of `media-done` | What it is |
|---|---|
| `id` | The one of the `upload-link`, `clip-link` or `page-link` before it |
| `text` | What the program read on the screenshot, or on the clip, line by line, with Windows' own text reader: at most 20,000 characters. An empty text says that there was nothing to read. Left out when it couldn't be read, and for the image of a printed page |

The program reads the picture before it says `media-done`, because the text can't be added later. A picture that is blurred isn't read, and the site keeps no text of one. For a clip, read about one picture in 5 seconds, and send each line once.

`saved: false` means that the site gave up waiting, a day after the first link: start again with `upload-link`, and send both files again.

**400** means that the site will never take this picture: the device wasn't set up, the account or the person isn't monitored, it was Private time, or the settings of that moment had switched screenshots off or blur on for 2 minutes or more. Delete it from the device. **403 from the file store** means that a link ended or a size was wrong: ask for new links. **503** from the site means that it has no file store for now: keep the picture and try later.

No screenshot is taken while the screen is locked or during Private time. The site shows a locked screen from the minutes.

## `clip-link`, for a recording that was asked for or that a rule makes

A clip goes the same way as a screenshot: ask for a link, send the file with a `PUT` and `Content-Type: video/mp4`, then say `media-done` with the same `id`.

| Part | What it is |
|---|---|
| `id` | The `id` of the `record` command. For a rule an id of its own |
| `fire` | Only for a rule: the `id` of the time that it fired. One clip for each |
| `at` | When the clip starts, in server time. At most 11 minutes after the device first heard of it |
| `account` | The fingerprint of the account in use when it starts |
| `seconds` | How long it became: 1 to 610 |
| `screen` | The number of the screen |
| `bytes` | The exact size, at most 200,000,000 |

The file is an MP4 with H.264 video and **no sound track**. It is made for watching in a browser, so the index stands at the front of the file.

- One clip at a time. A second one waits until the first has ended, and then has its full length. One that is stopped before it began isn't made.
- A clip shows one person. It ends when another Windows account comes to the front, when someone signs out and when the screen locks. The site refuses a clip that ends with someone else at the device, and throws one away when the minutes sent later show someone else in the middle of it.
- When `screenshots` is empty for the account, no clip is made of it. With `blur` on, each picture of the clip is blurred. A clip ends when either is switched on meanwhile.
- During Private time no clip is made. When Private time begins, the clip ends and is thrown away: the site refuses a clip that touches a minute of Private time.
- A clip that couldn't be sent stays on the device and goes later, for up to 7 days. In the meantime the site says that it failed.
- **400** means that the site will never take this clip. Delete it. The other answers are as for a screenshot.

## `page-link`, for the image of a printed page

Only for a print job that was sent with `pageImages: true`, and after the `upload-batch` it was in. It goes as a screenshot does: ask for a link, send the file with a `PUT` and `Content-Type: image/webp`, then say `media-done`.

| Part | What it is |
|---|---|
| `id` | An id of its own for the image, the same each time it is sent |
| `print` | The `id` of the print job |
| `page` | The number of the page, from 1 to 500: later pages of a longer job get no image. One image for each page, however many copies |
| `bytes` | The exact size, at most 5,000,000 |

The longest side is at most 1,600 pixels. The reply is `done: false` with `type` and `picture`, or only `done: true` when this page is already there. **400** means that the site will never take it, for example because the print job turned out to be from Private time: delete it from the device.

## `update-link`, for a newer version of the program

After the command `update`. The request has one part, `version`, the one in the command. The reply gives `file`, a link of 5 minutes to the file store, and `bytes`, its size. The reply is empty while the site doesn't have that file. **400** means that this device isn't told to install that version now, for example because the version was paused.

What the program does with it:

- It takes only a version newer than its own. The fingerprint counts, and it comes with the check-in, never with the link.
- The file goes straight from the file store into a folder that only administrators can open. A download that breaks off goes on from there at the next try: after a minute, then after longer and longer, 15 minutes at most.
- When the fingerprint is another one, the file is deleted.
- It waits with the install while someone watches the device or a clip is asked for, and doesn't begin it when the command no longer comes or a removal was approved.
- Nothing shows on the device, in either mode. The list of programs shows the new version. The stop for an update isn't reported as one.
- The version before is kept until the site has answered the new one. It comes back when the new one stops twice, or doesn't reach the site for 17 minutes in which the site answers others, and also when Windows starts again before it was decided. After an hour without internet, one that stays on may stay. When the version before came back because the new one didn't work, the program reports one stop, which counts against that version in the console.
- A version that failed on a device is left alone there for a day.

## Live view

Someone with the right to it watches one screen as real video, or fresh screenshots. The monitoring notice has told the person that this can happen. **Nothing is shown to anyone before that person has confirmed the notice:** the program answers `notice` instead. Nothing shows on the device while someone watches.

**A live view runs for as long as `live_start` with its `id` comes at a check-in.** `seconds` says how long it has left, and it can become more. When it is missing, or its time is over, the program stops at once. While one runs, the program checks in every 5 seconds. It also stops by itself when another Windows account comes to the front, when someone signs out, when the screen locks and when Private time begins, and says so with `live-answer`.

### Video: `video` is true

The browser and the device talk to each other directly over WebRTC, or through the relay when they can't. DayDesk's site never has the picture.

1. `offer` is the browser's half (SDP, with all its addresses). It comes until the device has answered that `offerNo`.
2. `servers` is the list of relay servers for `RTCPeerConnection`, with a password that works for 10 minutes. It can be empty; then only a direct connection can work.
3. The program answers with `live-answer`, once it has gathered its own addresses: one video track of the screen, H.264 or VP8, and one track of the device's speaker sound only when `sound` is true. **Never the microphone.**
4. A new `offerNo` on the same `id` renews the connection with a new password. The program makes a new connection for every offer, and the old one goes on showing the screen until the new one is up. The browser takes that as a renewal of its own connection, because the answer has another fingerprint and other addresses.
5. When `screen` changes, the same track shows the other screen. No new offer comes.

| Part of `live-answer` | What it is |
|---|---|
| `id` | The live view's |
| `account` | The fingerprint of the account in use |
| `offerNo`, `answer` | Which offer it answers, and the device's half (SDP), at most 20,000 characters |
| `refused` | In the place of those two: `no_video` (this device can't make video, so it is asked for screenshots), or why nothing may be shown now, which ends the live view and is told to the viewer: `person` (another account is in front, or nobody is), `private`, `locked` or `notice` (the person has not confirmed the monitoring notice yet) |

The reply is `goOn`. False means that the live view has ended.

### Fresh screenshots: `video` is false

Every 2 to 3 seconds the program takes a picture of `screen`, or of every screen when it is 0, and calls `live-pictures`. One call says which pictures of the last round have arrived and asks where to put the next ones.

| Part of `live-pictures` | What it is |
|---|---|
| `id`, `account` | As above |
| `sent` | The pictures that are in the store now: `screen`, and `at`, when it was taken |
| `pictures` | The next ones: `screen` and `bytes`, at most 2,000,000 |

The reply has `goOn`, `type` (`image/webp`) and `places`, each with a `screen` and `picture`, a link that works for 5 minutes for a file of exactly that size. A screen that isn't asked for gets no place. Each picture takes the place of the one before it, and all are deleted when the live view ends. `goOn` is false when the live view has ended, also because screenshots are off for this person. They are blurred when the settings say blur, and are at most 1,280 pixels wide.

## What is kept while there is no internet

Everything that can't be sent stays on the device, encrypted, for up to 7 days, and is sent when the internet is back, the oldest first. When the store is full, the oldest screenshots go first. Minutes, apps and events are always kept. A device without a seat keeps nothing.

## Removing the program

Anyone who starts an uninstall sees one window, in both modes. Its words are in 03-screens.md section 12. Windows lists the program as "DayDesk Device Manager". Removing it needs the User ID of someone at the company who may approve, and the code that this person gets by email. **Every try is told to the company's Super Admins and Admins.** Each User ID gives an alert, a line in the audit trail, the bell and an email. Each wrong code, and each try after the fifth, gives an alert and a line in the audit trail.

### `uninstall-request`, when a User ID was typed

| Part | What it is |
|---|---|
| `id` | A UUID that the program makes for this removal. The same one when the same window tries another User ID, and when a message is sent again |
| `approver` | What was typed: at most 8 digits, or empty |
| `offline`, `at` | Only for a try without internet: `true`, and when it was. See below |

| `state` in the reply | What the window says |
|---|---|
| `code_sent` | "We emailed a 6-digit code to the approver. Ask them for it." and the box for the code |
| `not_sent` | The User ID is right, but the email couldn't be sent. The same box: the approver can send a new code from Uninstall requests, or approve there |
| `refused` | "Uninstall not approved. 4 tries left this hour.", with `triesLeft`. The site never says why, and neither does the program |
| `too_many` | "Too many tries from this device. Try again in an hour. Every attempt has been reported to the company." `waitSeconds` says how long it takes |
| `approved` | This device's removal was approved already. `id` says which one: use it from now on, and go on with the removal |

Each User ID and each wrong code is a try, and a device has 5 an hour. A right code still works after the fifth. A new request takes the place of the one before it. When no answer came, the program sends the same request again within a minute, with the same `id`: that isn't another try, but the approver can get a second email, and only the newest code works.

### `uninstall-code`, when a code was typed

It sends the `id` and the `code`. The reply is `approved`, `refused` with `triesLeft` and `codeTriesLeft`, or `too_many`. A code works for 10 minutes and 3 tries. When `codeTriesLeft` is 0 it can't be used any more: the approver sends a new one from the site, or the window goes back to the User ID. While the window waits, the program checks in every 5 seconds, because the approver can also enter the code on the site. Then the command `uninstall` comes.

### `uninstall-done`, the last message

After an approval, in this order: stop recording, send what is still kept, send `uninstall-done` with the `id`, delete what is kept and the key, remove the program. The reply is `done`. Sending what is still kept takes 10 minutes at most. From then on the key answers 401, the device's seat is free and the device has left the list. If this message can't be sent, the program tries for up to 10 minutes and then removes itself anyway. The site takes a device as removed when it hasn't been heard of for a day after the approval.

### A try without internet

The program refuses it: "Uninstall not approved." It counts these tries itself, 5 an hour, and keeps each one with its own `id`. When the internet is back it sends them with `offline: true` and `at`. The site answers `refused`, sends no code, and tells the Admins.
