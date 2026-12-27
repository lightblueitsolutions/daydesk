# Security review

What the database lets people reach, and how a new table joins safely. The design is in 04-architecture.md section 5.

## Open to visitors who haven't signed in

No table. A function that must be open is added to `openToVisitors` in `tests/db/table-rules.ts` and explained here.

| Function | Why, and what it gives away |
|---|---|
| `sign_in_start(name, address)` | A preview link has no server key, so it asks this way. For a visitor it knows Demo Exports' people only, and answers with the random address of their sign-in and the tries left. Everyone else looks like an unknown name, and these tries are counted apart from the site's own |

A person's AI assistant has one:

| Function | Who calls it | What it checks first | What a stranger could do |
|---|---|---|---|
| `ai_use` | `/connect-ai`, for each call of an assistant | The key of the connection, of which only the fingerprint is kept and which works for an hour. Then the person's role, their own switch, that they are active, that the connection is live and the company isn't locked | Nothing without the key. With a copied one: what that person may see and do with the 17 tools, for an hour at most, and each call is written down. The person, their Super Admin or the switch in Role Master ends it at once |

The section "AI assistants" says more.

The Windows program calls these fourteen:

| Function | Who calls it | What it checks first | What a stranger could do |
|---|---|---|---|
| `device_enrol` | The Windows program, once | The company's enrolment code. Only its fingerprint is kept | Nothing without the code. With a leaked one: add Unassigned devices, at most 500 an hour, which record nothing. With the fingerprints of one of the company's devices too: take over its device ID, until that device's next contact, a minute later when it is on, gives it back. An Admin renews the code and the old one stops |
| `device_check_in` | The Windows program, each minute | The device's own key. Only its fingerprint is kept | Nothing without the key. With a copied one: report for that one device and read its settings, which name the company and the device's matched or chosen Windows accounts. An Admin cancels the key |
| `device_judge` | The Windows program, while a rule there blocks or asks by a productivity profile | The device's own key, and that the account in use there is one that may be recorded | The same: ask whether a name it already knows is held back there, 100 names at once and 600 times in 10 minutes. The answer never lists what a profile holds, nor its name. Nothing is kept of the question |
| `device_upload_batch` | The Windows program | The device's own key | The same: add events, minutes, apps, hardware, notices, print jobs and the other logs for that one device, in at most 120 batches an hour. It reads nothing back. Of what was saved before it can only set the end of a connection or a Private time that has none, and call minutes private, which removes what was noted in them. The site tells about where the device is; someone who calls the database function itself with that key could name another place |
| `device_upload_link` | The Windows program, for each screenshot | The device's own key, that the device may record, that the moment and the account belong to someone monitored, that it isn't Private time, and the capture settings | The same: ask for a place for a picture of that one device, 10 MB each, and 10 minutes' wait after 1,500. The answer is a path that nobody can guess. Nothing can be read. For the 5 minutes that a link works, the device could replace its own picture |
| `device_clip_link` | The Windows program, for a recording that was asked for | The device's own key, that someone asked this device for this clip, that it was made then, and as for a screenshot | The same: ask for a place for that one clip, of 200 MB at most |
| `device_page_link` | The Windows program, for the image of a printed page | The device's own key, that this device sent that print job within 10 days, that it has such a page, and that the device may record | The same: ask for a place for a picture of a page of that one device's own print jobs, 5 MB each |
| `device_update_link` | The Windows program, when it was told to update | The device's own key, and that this device is told to install this version now | The same: get the program's own file, which every customer's Admin can download. It can't change what a device installs: that goes by the fingerprint in the check-in |
| `device_media_done` | The Windows program, after sending a picture, a clip or a page. It also brings the text that was read on it | The device's own key, and that the place was given to that device | The same: say that a picture arrived, and what stands on it. It is believed, so a false one shows as a picture that can't be loaded, or as a text that isn't on it |
| `device_live_answer`, `device_live_pictures` | The Windows program, while someone watches | The device's own key, that this live view is of this device and still runs, and that the same person is still there. Otherwise it ends | The same: show something false to someone who watches that one device, and get places for pictures that are deleted when the live view ends. At most 5,000 calls an hour |
| `device_uninstall_request`, `device_uninstall_code` | The Windows program, when someone at the device wants to remove it | The device's own key. 5 tries an hour for each device, wrong codes included. A User ID that is unknown, of another customer or of someone who may not approve gets one and the same answer | The same: ask for that one device's removal, which tells every Super Admin and Admin, and emails a code to an approver whose User ID they know, 15 times an hour at most. Tries that the device reports from the time it was offline are listed, 100 an hour at most, with one email an hour. A right code can't be guessed: 3 tries for each. A right User ID does get another answer than a wrong one, because the window then asks for the code |
| `device_uninstall_done` | The Windows program, as its last message | The device's own key, and that this removal was approved | Nothing without an approval |

They run as a visitor because the Windows program has no sign-in and the server key must not be used for it (04-architecture.md AD-11). The customer and the device come from the code or the key, never from the message. A cancelled customer is refused by all fourteen. The program calls `/api/device/...` on the site, which only translates the message and is closed on previews.

## Open to signed-in people

| Function | What it does |
|---|---|
| `session_start`, `session_check`, `session_end` | Starts, checks and ends the caller's own session. The first two also say whether a new password or a second step has to come first |
| `me` | The caller's own details and rights |
| `my_two_factor`, `two_factor_off` | How the caller's own second step works, and switching it off where the role allows it. Switching off needs a code from the last 5 minutes |
| `second_step_skip` | Lets the caller's own session go on without a second step, for Demo Exports only. Preview links use it, because they have no server key. It opens made-up data only, and never counts as a fresh code |
| `sessions_list`, `sessions_end_mine`, `sessions_end_others` | The caller's own devices. Everyone's need the right to manage sessions |
| `role_two_factor_save`, `role_two_factor_counts`, `auto_sign_out_save`, `wrong_password_email_save` | Security settings. Each checks its own right. Making two-factor weaker needs a code from the last 5 minutes, and only a Super Admin changes the Super Admin role |
| `my_company` | The company's name, reporting chain and own words, which every page needs. Nothing else of the company's row |
| `company_update` | Name, short name and GSTIN, with `company.manage` |
| `places_list`, `teams_list` | With `masters.view`: the locations, areas and teams the person sees, and counts of only the devices and people they see |
| `location_save`, `location_deactivate`, `area_save`, `team_save`, `terms_save` | With `masters.manage`. A location with devices or people in it is not deleted. The database counts, not the page, and a rule on people and devices keeps anyone from being put in a deleted one. A deleted location keeps its row for the records of the past |
| `leaders_list` | Names and roles of people who can run a team or approve, among those the person sees. With `masters.manage` or `roles.manage` |
| `roles_list` | With `roles.view`: every role, its rights, its approver, and the names of up to 20 people the person sees |
| `role_duplicate`, `role_rename`, `role_delete`, `role_rights_save`, `role_mode_save`, `approver_save` | With `roles.manage`, never for the Super Admin role. Nobody gives, takes or copies a right they don't hold, and nobody changes the monitoring mode of their own role. A role that someone has, active or not, or that a hand-over in progress names, is not deleted |
| `handover_now`, `handover_confirm`, `handover_cancel` | Only for the two people in the hand-over |
| `username_free`, `username_change` | Says whether a username is free, 60 times a minute at most, and changes the caller's own |
| `devices_page`, `device_page` | The devices that the caller sees, and one of them with its set-up, hardware, Windows accounts and the monitoring notice. Both need the rights to monitoring and to devices. On a multi-user device an account whose person the caller doesn't see is left out, also from the count and from "Signed in now" |
| `device_choices` | The people and areas that a device can be given. Needs the right to set devices up, and names only the people whom the caller sees |
| `people_day`, `person_day` | One day of the people whom the caller sees: the figures, what they are doing now, and for one person the timeline and the apps. When its alerts were raised comes only with `alerts.view`, and never about the caller. Both need the right to monitoring. Someone out of the caller's view gives nothing, as if they didn't exist |
| `summary_day`, `now_board` | Yesterday's figures and today's states of the people whom the caller sees, 50 at a time. Both need the right to monitoring. The team choices are only the teams the caller sees, and another team gives nothing |
| `place_page`, `places_menu` | The locations and areas in the caller's scope with the devices they see. Both need the rights to monitoring and to devices. A place outside the scope answers like one that doesn't exist. The name of a person whom the caller doesn't see is left off a device |
| `my_day` | The caller's own today and the 7 days before it: first and last activity, worked, idle, breaks and productive. No screenshots, apps, websites or typing. Only in Interactive mode |
| `my_private_time` | On which of the caller's own devices Private time is on now, by the device's number, and since when. It takes no person, so nobody can ask about someone else |
| `starts_at` | Which page is the caller's first one: a single word |
| `typing_period` | Counts of key presses, clicks and mouse minutes over a period, for the people whom the caller sees. Needs the right to monitoring, so an Employee can't ask for their own typing speed. It never says which keys were pressed, because nothing records that |
| `capture_list` | The capture settings of the people, devices and locations whom the caller sees, of each role that has one, and of each kind of device. Needs the right to see them, which Manager and Admin have. What else can have one is named only to those who may change them |
| `capture_save`, `capture_remove` | Makes, changes or takes away one capture setting. Needs the right to change them, which only Admin and Super Admin have. Never for the caller, their role, their device or a device with their Windows account. A device's setting ends when its person or its use changes, and nobody ties their own Windows account to a device that has one, so nobody can prepare a setting and then give themselves the device. Written to the audit trail with the values before and after |
| `shots_day`, `media_link` | One hour of screenshots of one person whom the caller sees, or of a device's pictures that belong to nobody and were taken in a place in the caller's scope, and where the whole pictures are. Both need the rights to monitoring and to screenshots. The answer has places in the file store, which open nothing without the server's keys: the server turns them into links for 5 minutes. Pictures from Private time and those past 3 years are left out |
| `screenshot_blur` | Super Admin only, with a reason. It starts a blur and answers with new places that the database chose. The picture changes only when the server has put the blurred copy there |
| `record_start`, `record_stop` | The right to live view, and to see whoever is at the device at that moment. The device must be online and recording. Every start and stop is written to the audit trail. The device is only told while that same person is still there. Someone who asked for a clip can take back their own asking. It ends when nobody who asked is left |
| `live_wall`, `live_start` | The rights to monitoring and to live view, and to see whoever is at the device at that moment. The last screenshot of a device shows only with the right to screenshots as well. One live view at a time for each viewer, and 25 videos for each customer. Every start and stop is written to the audit trail. The view ends when someone else comes to the device, in Private time, when the screen locks, 5 minutes after the last "Keep watching", and 30 seconds after the page was closed |
| `live_offer`, `live_show`, `live_extend`, `live_look`, `live_end`, `capture_now` | Only for a live view that the caller started and that still runs. Each of them but `live_end` checks again that the caller has the rights and may still see that person, so a changed scope ends the view within seconds. `live_look` also ends it when that person isn't there any more. The addresses of the device's network in its answer go to that viewer alone, and are deleted when the view ends. `capture_now` and fresh screenshots are refused when screenshots are off for the person |
| `capture_switches`, `live_sound_save` | Whether live view may have the device's speaker sound. Seeing it needs the right to see the capture settings, changing it the right to change them. Never on a device with private accounts |
| `profiles_page`, `profile_read` | The areas, teams and productivity profiles with their shares of the last 30 days, and one profile. Need the right to see them, which everyone but an Employee has. The whole company's answers are for all of them. A profile is for those who see at least one person, device or place that it is for; what else it is for is said without its name. Shares and names of apps come only from people and devices that the reader sees. The devices and other profiles to pick from are only for those who may change profiles |
| `profile_used`, `profile_preview`, `profile_decides` | What was used where a profile counts, or where one would, whom it would be for, and which profile decides for a person, a device, an area, a team or everyone. The last two are only for those who may change profiles (Admin and Super Admin), and so is what was used where nothing is saved yet. Someone or something of another company doesn't exist for them |
| `profiles_set_up`, `profile_put`, `profile_end`, `profiles_upload` | Makes, changes and removes profiles, any number at once or none of them, with a rule for each if the caller may make rules; and takes in a sheet of 5,000 rows at most. Need the right to change profiles. At most 200 profiles, 10,000 entries on a list, 500 picks for one profile, and 200 changes in 10 minutes from one person. What is picked for one profile goes off the one that had it, only when the caller moves it. A sheet of the older kind names people, devices and places by words: one that belongs to another company gets the same answer as one that doesn't exist. Each change is written to the audit trail |
| `profiles_unlisted` | What was used and is on no list. The page doesn't ask for it any more; it stays for one release, for pages that are still open. Only for those who may change profiles |
| `company_defaults`, `defaults_save` | The company's choices about time. Seeing them needs the right to see the company's settings, changing them the right to change those. Only known choices within their limits are taken. Each is written to the audit trail with the value before and after |
| `shifts_page` | The shifts of the teams the person sees, the break policy, and the learned lunch windows of the places they see. Needs the right to see the rules |
| `shift_save`, `shift_remove` | Adds, changes or removes a team's shift. Needs the right to change the rules, which only Admin and Super Admin can have. Another company's team or shift doesn't exist for them. Each change is written to the audit trail |
| `break_save` | Changes the break policy, with the same right. Only known boxes within their limits are taken. The old policy is kept with its date, and the change is written to the audit trail |
| `recordings_list`, `recording_open` | The clips of those whom the caller sees, with the right to recordings. The second says where one file is, and writes that opening to the audit trail |
| `screen_text_search`, `screen_text_of` | The screenshots and clips on which some words stand, and all the text of one. Needs the rights to monitoring and to screen text, and shows only what the caller sees. The text can't be read from the tables. Opening the picture or the clip itself needs its own right as well |
| `prints_page` | The print jobs of those whom the caller sees, with the right to monitoring. Whether a job has page images is told only to those with the right to screen text, and can't be read from the table |
| `print_pages_of` | Where the page images of one print job are, for short links. Needs the rights to monitoring and to screen text, and to see that person or shared device. Nothing older than a year |
| `peripherals_log` | USB devices, scans and what was copied, of those whom the caller sees, with the right to monitoring. Scans and the clipboard need the right to screen text too, and without it not even their number is told. The tables themselves ask for the same rights |
| `network_log` | Connections and internet drops, of all time or of a period, a kind or one device, with today's totals, of those whom the caller sees, with the right to monitoring. The device's kind, make and model are never told of an employee's own device |
| `device_history` | Who had one device that the caller sees and from when to when, also under the numbers it had before, with the rights to monitoring and to devices. People whom the caller doesn't see are left out, and so are earlier numbers that the caller may not see |
| `location_log`, `sign_in_log` | About where devices were, and failed Windows sign-ins, of those whom the caller sees, with the right to monitoring |
| `device_logs` | The latest connections and entries of one device that the caller sees, with the right to monitoring. It never holds what was copied or scanned |
| `log_switch_save` | Switches the clipboard log or location snapshots on or off for the company, with the right to manage capture settings. In the audit log. Nothing from before the switch is ever taken |
| `device_assign`, `device_account_match` | Sets up a device (its use, owner, person or Area), and ties one Windows account of a multi-user device to a person. Both need the right to manage devices, and both the device and the person must be in the caller's own view |
| `uninstall_list` | Every attempt to remove DayDesk from the devices that the caller sees. Needs the rights to monitoring and to manage devices |
| `uninstall_approve`, `uninstall_new_code` | Only for the approver whose User ID was typed at the device, while they still have the right, within 24 hours. Approving needs the code from their email: 3 tries, 10 minutes. A new code ends the one before it, 3 in 5 minutes at most |
| `device_describe` | An Admin's own words for a device, and whether it is a desktop or a laptop. It needs the right to manage devices, and the device must be in the caller's own view. It is written in the audit trail |
| `device_is_same` | Says whether a device is the earlier one that the site thinks it may be. It needs the right to manage devices, and works only while the site asks and only for that one device. It is written in the audit trail |
| `device_key_cancel`, `enrolment_code_renew` | Cancels a device's key and gives back its seat, and makes a new company code for the installer. Both need the right to manage devices. The new code is only in the name of the file that this person downloads, which also needs the right to download the program. The file itself holds no code |
| `users_list`, `user_details` | With `masters.view`: the people the caller sees, also those who left. A scope that names a place, team or person the caller doesn't see says so without the name |
| `roles_to_give`, `user_create`, `user_update` | With `masters.manage`. Nobody gives or takes a role with a right they don't hold, and nobody changes their own role, monitoring or two-factor choices here. Someone else's two-factor choices need what resetting it needs. An address that someone gets before they have ever signed in gets the invitation, and the link before it stops. Only the Super Admin changes the Super Admin, whose role moves by a hand-over only. Only a Super Admin's or an Admin's role can hold this right, and both see everyone. A User ID never changes. `user_update` gives a productivity profile only to who may also change those |
| `invite_send`, `user_new_password`, `two_factor_reset` | Help with someone else's sign-in, for a caller who holds every right of that person's role, and never for the Super Admin. No password or code is shown to the caller. Asking for a new password signs the person out everywhere, at Supabase too, and lets a code sent to their own address set a new one for 24 hours |
| `user_email_start`, `user_email_finish` | Only a Super Admin changes the address of someone who has signed in, with a code sent to the new address. 3 tries, 10 minutes, 10 codes an hour. The old address is told |
| `user_deactivate`, `user_reactivate` | With `masters.manage`. Leaving ends every session, link, code and remembered computer at once. History stays. The only Super Admin can't be deactivated |
| `scope_preview` | With `masters.manage` or `rules.manage`: whom a picked scope covers and on how many devices. It takes only places, teams and people of the caller's company |
| `checklist`, `checklist_tick` | With `masters.manage`: the set-up steps |
| `messages_page`, `channel_switch`, `template_message_save`, `template_message_reset`, `deliveries_page` | Template Master, with `masters.manage`. Security messages, invitations, codes and payment reminders can't be switched off by email. The email about 3 wrong passwords also needs `company.manage`, as on Security and sign-in. Whoever may not see money doesn't see messages about budgets in the log. Words may hold only the placeholders of their event, and are sent as plain text. Changes are written to the audit trail |
| `notifications_page`, `work_push_save`, `alert_rule_switch` | The first two with `company.manage`, switching an alert on or off with `rules.manage`. Written to the audit trail |
| `alerts_page`, `alert_counts` | The alerts and disputes of those whom the caller sees, with `alerts.view`. Nobody sees an alert or a dispute about themselves here. An alert about a device alone goes by its place. One about a budget's money is only for those who see clients |
| `alert_review`, `dispute_decide` | With `alerts.decide`, for an alert that the caller sees. A disputed alert is decided, not marked as resolved, and only once. Written to the audit trail |
| `alerts_silence_today`, `alerts_silence_undo` | With `alerts.decide`, for a location that the caller sees, until midnight there. Only late, silent and idle alerts are held back. Written to the audit trail |
| `alert_rules_page`, `alert_rule_save` | Seeing the rules needs `rules.view`, changing them `rules.manage`, which only Admin and Super Admin can have. Only known roles, ways and limits are taken. Written to the audit trail |
| `rules_page`, `rule_page` | The company's rules, with `rules.view`. Whom a rule covers is counted only for the people the caller sees. When it last fired is said only about people the caller sees, never about the caller. The names and addresses that a rule tells are shown, because whoever may read rules has to know where its messages go |
| `rule_save`, `rule_toggle`, `rule_delete` | With `rules.manage`, which only Admin and Super Admin can have. Only people, teams and places of the caller's company are taken, and only known types, limits and actions. Emails can go outside the company, so the audit trail names each outside domain that was added. A deleted rule keeps its row, so that its alerts still have a name |
| `insights_page` | The flags and risk scores of the people whom the caller sees, with `monitoring.view`, which an Employee can't have. Nobody sees what was noticed about themselves, here, in the tables or as an alert. People who aren't monitored any more are left out |
| `input_app_allow`, `input_app_disallow` | With `rules.manage`, for an app in a flag that the caller sees. Its steady input is no flag from then on. Written to the audit trail, and can be taken back |
| `rule_preview` | With `rules.manage`: how many people and devices a picked rule covers and how often it would have fired yesterday |
| `my_alerts`, `dispute_open` | The caller's own alerts, and saying once of each that it is wrong. Only in Interactive mode |
| `my_notifications`, `notification_save` | The caller's own choices |
| `push_allow`, `push_remove`, `push_here` | The caller's own browser. Twenty browsers for each person at most. Someone who signs in on a browser that another person used takes it over, so nobody gets the messages of the one before |
| `audit_list`, `audit_download` | With `audit.view` and `audit.export`. A download is written to the audit trail before the file leaves |
| `targets_page` | With the right to monitoring. A target of a team or a role shows only to someone who sees everybody in it, and hours only of those whom the caller sees |
| `target_save` | Sets what is expected of a person, a team or a role from today on. Super Admin and Admin for everyone they see; Managers for their own people and the teams they run; nobody for themselves. Written to the audit trail with the value before and after |
| `report_run` | One of the 18 reports, 50 rows at a time on the page and 25,000 in a file, also only some of its days. Needs the right to reports and the right of the page that shows the same: monitoring, screen text for scans, the audit trail for the Live view log, the right to budgets, and so on. It shows only whom the caller sees, and at most a year. Someone who may not read rates is never told that a budget's money is used up |
| `report_choices` | The reports that the caller may open, and the people, teams, places, projects and tasks to filter by: only what they see |
| `scorecard_page` | The last whole week of those whom the caller sees. Flags need the right to see them, and nobody sees how many are about themselves |
| `report_downloaded` | Writes a download to the audit trail, before the file leaves. It takes only names of reports that the caller may open |
| `report_make` | Has a report of more than 100,000 rows made in the background. 3 may wait at once for each person. In the audit trail |
| `export_open` | Where a finished file is. For the person who asked for it, for 24 hours and while they still may open that report. A scheduled one also for the colleagues to whom it was sent, for 7 days. One with screenshots opens only while they have each of the rights, and the person or the place is still in their scope |
| `schedules_page`, `schedule_save`, `schedule_remove` | With the right to schedule: the caller's own schedules, and all of the company's for someone who sees everybody. Only a report that the caller may open, to 20 people of the company or addresses at most. A report is made with the rights and the scope that its owner has on that day, and a schedule whose owner lost the right ends. The audit trail says when someone outside the company was added and each time something was sent to them. It names the part of the address after the @, never the whole address |
| `email_people` | For the box "Send to": up to 8 active people of the caller's company whose name, username or address fits what was typed, with their address. Needs the right to schedule reports or to manage rules. It isn't limited to the people whom the caller sees, because a report may go to anyone in the company |
| `import_choices`, `import_preview`, `import_commit` | An import of users or devices needs the rights to add them by hand, one of tasks or of app lists the same. Each row goes through the same checked function as the page for one, so nobody can give a role, a place or a project that they couldn't give there. A preview says which usernames and emails are taken anywhere in DayDesk, as the form for one user does. So a check of users is in the audit trail, and there are 20 files of 500 rows in 10 minutes at most. A preview is kept for its own person only and saves nothing else |
| `kept_for` | How long one kind of data is kept in the caller's company, for the note on its page |
| `retention_page`, `retention_effect` | The periods, for the Super Admin and an Admin who was given the right to look. What a shorter one would delete, for the Super Admin only |
| `retention_set` | Changes a period. Super Admin only. The database refuses a shorter one that wasn't confirmed, and the page wants the word DELETE for it. In the audit trail with the old and the new period |
| `export_start`, `export_page`, `export_size` | The export of everything. Super Admin only, also of a company that is locked for non-payment, because the data is theirs. One at a time and 3 a day at most. In the audit trail. It leaves out patterns and results of the task check that are about the Super Admin who asked |
| `export_part_open` | Where one part of that export is, for 24 hours, and only for the Super Admin of that company. The page gives a link of a few minutes for it |
| `media_export` | Has an hour or a day of someone's screenshots made into a file. Needs the right to export them, the right to see screenshots, with recordings also that right, and the person in the caller's scope. 3 may wait at once. In the audit trail with the person, the day and the hours |
| `recording_export` | Where one clip is, to save it. The same checks as playing it, and the right to export. In the audit trail |
| `subscription`, `seats_request` | The plan, prices, seats and seat requests of the caller's own company, and asking for more. Super Admin only. At most 5 requests wait at once, and a repeated one counts once. Whoever may set devices up learns from `device_choices` only whether a seat is free, never how many or what they cost |
| `support_access_open`, `support_access_close` | Super Admin only. Lets DayDesk's support open the company's screenshots and recordings for 24 hours at most, or ends it at once. Both are written to the audit trail |
| `support_ask` | Everyone who is signed in, for a request on the Support page. It takes nothing, counts the caller's own tries (10 a day), refuses once 80% of the day's emails are used, and answers with the support address of the console. The website then sends one kind of email out of DayDesk to that address: what the person wrote, and from their sign-in their name, User ID, email address, role, company, Organisation ID, browser and system. Nothing of it is kept, and what the form says about who they are is ignored |
| `notices` | The banners meant for the caller's own company, and for its Super Admin a late invoice |
| `lock_notice` | Only when the caller's company is locked: the company's name, and for a Super Admin also the unpaid invoice, whom to write to and the day recording stops. Nothing else of a locked company opens |
| `ai_asks`, `ai_allow` | What the page with "Allow" shows, and the code for the app after it. The app and the address it gets its answer at must be known. The role and the person's own switch must be on. A try without is written down |
| `ai_mine`, `ai_switch` | The caller's own assistants, and their own switch. Switching on needs the role |
| `ai_disconnect` | Ends one of the caller's own assistants or all of them, and for the Super Admin those of others in the company. In the audit trail |
| `ai_activity_page`, `ai_activity_download` | What the caller's own assistants did, and for the Super Admin those of everyone. The file is for the Super Admin only and in the audit trail |
| `ai_figures` | How often the caller's own assistants were used in the last 30 days, by day and by tool, and for the Super Admin those of everyone. Only counts, never what was asked or answered |
| `ai_settings` | The page AI Connector: which roles have it, and for the Super Admin everyone's connections. Needs the right to see roles |
| `role_ai_save` | Whether a role may connect assistants. Needs the right to edit roles. Off ends the connections of that role. The Super Admin's own role always has it |

Supabase itself is open to anyone who has the public key. It knows people by random addresses only, so it can't be asked whether someone has an account or to try a password. A trigger on `auth.users` refuses a new password unless DayDesk allowed it in the last minute or asked for it.

A sign-in token alone opens nothing: `app.my_user_id()` also wants a live row in `sessions`, no waiting password change, no second step that is still owed and a company that isn't locked. `app.live_sessions` is the one place that decides whether a session is over.

The helpers in the table below that start with `my_`, `app.can` and `app.sees_everyone`. They only answer about the person who asks. A new function that people may run is added to `openToSignedIn` in `tests/db/table-rules.ts`. It checks who is asking, their right and their scope before anything else.

What a company has bought counts as well as the role. `app.can` answers no for a right of a module that the company doesn't have, functions without such a right call `app.need_module`, and the policies ask `app.my_company_has` or leave out what the `app.my_gone_...` functions name. Every right, message event, alert type and report names its modules, and `tests/db/modules-of-functions.ts` says for each function which module it belongs to, so a new one can't be forgotten.

A person's mobile number isn't readable from `users`. A checked function gives it.

## Open to the server key

`jobs_run`, which the scheduler starts each minute and which answers only with the names of failing jobs, and `sign_in_start`, `code_request`, `code_use`, `invite_open`, `invite_claim`, `invite_finish`, `user_first_password` and `username_free`. Codes and links are stored as fingerprints only. A code works once, for 10 minutes, with 3 tries, and 3 can be asked for in 5 minutes. A right code whose new password is refused is kept once more, which counts as asking for one. 10 wrong codes in a day stop them for a day.

For large reports the scheduler's step runs `export_take`, `export_rows` and `export_done`. The first gives out one report that waits, for 5 minutes. The second reads its rows, some days at a time, as the person who asked, with the rights and the scope that they have at that moment. The third takes only the place that the first one chose, and tells the person.

For an export of everything it runs `export_part_take`, `export_report`, `export_rows_of`, `export_files` and `export_part_done`, and for screenshots `media_files`. Each takes the number of a job and finds the company, or the person who asked, in that job, never in what the caller says. They leave out private time, and everything that is older than the company keeps. A finished file is deleted a day after its link ends.

`expired_take` gives the places of files whose period is over, and `expired_gone` removes the rows of those that the store has deleted. So a file is always gone before its row, and a fault of the store leaves both for the next minute. `app.retention_due` holds what the night found to be too old, and a row that isn't is refused, whatever the site says. A period that is made longer counts at once, a shorter one from the next night. `app.job_retention` only notes, once a night, what is due; `expired_take` deletes the rows that have no file. A file that the store refuses to delete holds up nothing else. No job deletes from the audit trail, or a payment. A customer that left is locked and looked at once more before its data goes.

`export_shared` answers to the page `/shared/...`, which someone outside opens from a scheduled email without signing in. It knows only the fingerprint of a link, which is 64 random letters and digits. It gives the place of that one file, until 7 days are over, that address or the schedule is removed, or the company is locked. `app.file_links` holds the fingerprints. The link itself stands in `app.outbox` until its email has left. Nobody can read either.

For the second step it also runs `two_factor_send`, `two_factor_code_use`, `two_factor_save`, `two_factor_app_start`, `two_factor_app_finish`, `backup_codes_save`, `backup_code_use` and `handover_start`. The server names the session, and the database takes the person from it. An authenticator secret is encrypted with `TOTP_ENCRYPTION_KEY`, tied to its person, before the database sees it, so a copy of the database opens no account. A code from the app works once.
The console's functions are here too: `console_...`, `customer_...`, `invoice_add`, `payment_record`, `prices_save`, `seats_decide`, `banner_...` and `rollout_...`. The next section says what they check.

`messages_take` hands the waiting messages to the scheduler's tick, each with today's address or browsers, `message_done` says how it went, and `message_direct` and `message_note` do the same for a code that someone waits for. Only someone who is still active gets one. A browser gets messages only while the sign-in that allowed them is open. A message to a made-up `.example` address never leaves. The delivery log has the event, the person and the result, never the words. `email_sent` only adds one to the day's count of emails; it takes nothing and gives nothing back.

A device shows alerts only to the Interactive person who is at it, and only their own. `app.shown_to` decides that at the moment of the check-in, from the Windows account in front, so a private account and a shared device get nothing. Activity on someone's own device counts as theirs in every Windows account, so while a second account is in use there nothing is shown at all. A dispute or an answer to the idle question that a device sends counts as that same person's. What a device may send of them is limited in number and length.

A device gets only the rules that it has to watch for, for the account that is in front, and never whom a rule tells. What a rule watches for can be a private word, so an alert and every message name the rule and never the word; the site that was opened is the one thing they repeat. A device says that a rule fired, and the site checks that the rule covers that person, that it was on, and that it wasn't Private time. It takes at most 300 an hour from one device, and pictures and clips only for as long as the rule says. In Background mode the device is told of no warning, and the employee gets no message.

`screenshot_blurred` puts a blurred copy in the place of a screenshot, once, and writes the reason to the audit trail. Only the server may call it, so nobody can put another picture there. `files_to_delete` and `files_deleted` tell the scheduler's tick which files nothing points to any more, and take them off the list. Only that tick and the blur use the key that can delete files.

`uninstall_code_send` puts the fingerprint of a new code with a removal that a device just asked for, and gives the server the approver's address to send it to. The device only hears whether it left. `uninstall_code_unsent` notes that the email failed, so that the page says so.

`wake_channels` gives the names of the channels on which chosen devices listen for "check in now". The site names a device there only by something that the database has just accepted from that same person. Whoever knew a name could only make that device check in.

The website sends the server key itself with two requests more: signing in and renewing a sign-in at Supabase, so that Supabase limits each visitor by their own network address (`src/lib/database/sign-in-fetch.ts`).

Before a password is looked at, Cloudflare Turnstile checks that a person is there (`src/lib/captcha.ts`), on the sign-in page and in the console. A refused visit counts as no try, so a robot can't lock anyone out and learns nothing about who has an account. Supabase's own CAPTCHA switch stays off: it lets every request with the server key through. Going to Supabase directly with the public key needs a person's random sign-in address, which is given out for Demo Exports only. Cloudflare learns the visitor's browser and network address, and never the name or the password. Its script may run on the site's pages because the sign-in can open without a new page; in the console it may run on the sign-in only.

A browser's message address comes from the browser, so the site sends only to the message services of Google, Mozilla, Microsoft and Apple (`mayBePushedTo` in `src/modules/messages/push.ts`), and never follows a redirect. What it sends is locked with that browser's own key. `public/push.js` shows a message and opens the link that the server put in it. It keeps no page and sees no request.

The server key skips row security, so a function it needs is granted to `service_role` by name, and tables never are.

Whoever opens 20 invitation or shared links that don't exist within 10 minutes waits 15 minutes, by network address. A link that was right once never counts, so an office behind one address can open its own.

For the sign-in of an AI assistant the site runs `ai_app_add`, `ai_code_use`, `ai_key_renew` and `ai_key_end`. Codes and keys are stored as fingerprints. None of these reads a company's data. A used renewal is kept as a fingerprint for 30 days: whoever comes with it again has a copy, and the connection ends.

## The console

DayDesk's own people sign in at `product.admin.console.daydesk.in`, apart from customers. Any other address answers 404 for its pages, that address answers 404 for the product's, and previews have no console.

1. **Product-wide tables.** `product_identity`, `platform_admins`, `platform_backup_codes`, `platform_sign_ins`, `platform_sessions`, `platform_audit`, `platform_settings`, `announcements`, `program_versions` and `program_rollouts` belong to no customer. They have row security on and no rule, so nobody signed in can read them. They are named in `productWide` in `tests/db/table-rules.ts`.
2. **Signing in.** Cloudflare's check for robots comes first, before anything is counted. Email, Product ID and password, then the authenticator app or a backup code, then an emailed code. Each step works only for the browser that passed the one before. Every failure has the same answer, for an unknown email too. Five failures in 10 minutes, for one account or one network address, stop sign-in for 30 minutes and email every Product Admin. Someone who doesn't have the Product ID is counted apart, so they can't keep a Product Admin out, and a session that is already open has a count of its own. Such strangers cause at most one email in 30 minutes and 60 lines an hour in the log. A home or office network counts as one address.
3. **The Product ID** is made inside the database and never leaves it, except on the console's own pages for someone signed in. It isn't in the repository, a log, an address, an email or an error report. The owner reads it once in Supabase.
4. **Sessions** end after 30 minutes without use, and after 8 hours. The cookie belongs to this address only and is never sent from another site. A console session opens no customer table, because the database knows no such person there.
5. **Every console function** starts by checking the session. One that changes something also wants the second step within the last 5 minutes, and writes to `platform_audit`. A repeated request gets the first answer and changes nothing twice.
6. **What the console shows** about a customer: its name, plan, payments, main contact and daily totals. Never its people, devices, activity or screenshots.
7. **Screenshots and recordings** open through `console_media` only. It refuses unless that customer's Super Admin has support access on at that moment, and writes to both the customer's audit trail and the console's. Live view has no such door.
8. **Updates.** A Product Admin gives the version and the file's SHA-256. The database chooses the devices and stops by itself when too many go silent. The program must install only a file with that fingerprint.
9. **The pages** are plain HTML with no outside script. The browser is told to run only the script whose fingerprint is in the page's headers, and a change is accepted only from the console's own pages.
10. **A new Product Admin**, or one who lost everything, gets a link by a reviewed change. The link works once, for 7 days, and needs the Product ID too.

## What a device sends

The program names a Windows account, never a person. The database works out who gets the credit from the history of that device at that moment (`app.credit`), and refuses what must not be kept: a device that isn't set up, a private account, or a person who isn't monitored. On a device where only selected accounts are monitored (`devices.only_selected`: always an employee's own, and a company's when an Admin says so) a private account's name is never stored, and earlier ones are deleted at that change, which also ends a live view that is open. That a notice was confirmed there stays on record, without the name.

What a device is told (`devices.settings`) names its Windows accounts, so signed-in people can't read that column. What belongs to nobody, such as a shared device's minutes, shows to those who see the Area where it happened, whatever became of the device since.

`app.machines` holds a device's device ID and the fingerprints of its parts. It stands in the `app` schema, and only the database's own functions read it. The program sends fingerprints, the database mixes each with the customer's id before it keeps it, and compares devices within one customer only, so nobody learns that a device was at another company. What a program sends when it joins is compared and not kept. Of a device that becomes employee-owned the fingerprints, the UUID and the kind of device are deleted. The device ID itself is random and says nothing about the device. An earlier device that turns out to be on as well gets its device ID, person and place back by itself (`app.came_back`). The UUID in readable form stands in `device_hardware` alone, of company-owned devices, and like the rest of the hardware it can be read by those who may open that device and nobody else.

`activity_minutes` and `app_usage` are cut into one table a month. Those stand in the `app` schema, which nobody can reach, so the read rules can't be walked around.

## AI assistants

An assistant signs in with OAuth 2.1 and PKCE, and gets a key that opens `/connect-ai` and nothing else: it isn't a sign-in at Supabase, and no page or table knows it. `ai_use` checks the key, and then the database answers as that person for this one call (`app.ai_now()`), through the functions of the pages. So whatever a page wouldn't show, an assistant doesn't get. The server key has no part in it.

A connection ends with the role, the switch, a new password, a reset second step, a deactivation, or Disconnect. A call holds no lock that another call or an ending waits for, also when it runs for long.

What needs a session of the person goes by `app.my_session()`, which knows no assistant: passwords, second steps, sessions and all that only the Super Admin may do. The functions about assistants themselves refuse an assistant (`app.need_me()`), so none can allow or keep another.

A new tool is a row in `app.ai_tools`, a branch in `app.ai_run` that calls the function of a page, and its words in `src/modules/ai/tools.ts`. It never reads a table itself.

What others wrote reaches the assistant: a comment or the title of a window can hold a command to it. The tools can do little harm for that reason. Each answer goes back as data, and the instructions to the assistant say that it isn't from the person.

## Adding a customer table

The database tests check points 1, 2, 3 and 5, and that nobody can write directly. A reviewer checks the rest of point 4.

1. `entity_id uuid not null references public.entities (id)`, and an index that starts with it.
2. A link to another customer table carries the customer too: `foreign key (entity_id, x_id) references public.x (entity_id, id)`, with an index.
3. In the same migration: row security on, one read rule for `authenticated`, and `grant select`. The rule starts with `entity_id = (select app.my_entity_id())`. Then `and`, and a check of role or scope, or both. A table that the whole company may read is named in `openToTheCompany` in `tests/db/table-rules.ts` with its reason. Every helper is inside `(select ...)`.
4. No direct writing. A change goes through a checked function that also calls `app.write_audit` in the same transaction.
5. A row for the table in `tests/db/two-customers.ts`, so the A-against-B test covers it.

## Changing or deleting rows in a function

Supabase refuses a change or a delete without a `WHERE` in whatever the website asks for, inside a function too. A table of one row needs it as well, such as `where only_row`. The database tests switch the same guard on while they ask as the website does, and `tests/db/no-where.test.ts` reads every function for it. That test can't read a statement that a function puts together as text, one on a temporary table, a trigger function that no trigger uses yet, or an SQL function that takes any type, so a reviewer checks those.

## Tried as an attacker

These tests run with every change, against two companies of which each table has rows:

| Test | What it tries |
|---|---|
| `tests/db/attack.test.ts` | Each role of one company calls every function that is open, with the other company's IDs in every place. Nothing of the other company comes back, and none of its rows changes. A new function that takes an ID, a code or an answer and has no call in `attack-calls.ts` fails it |
| `tests/e2e/addresses-apart.spec.ts` | Each role opens every page, list, file and download of the other company by its address |
| `tests/e2e/scripts-as-text.spec.ts` | Every word that a company can type, or that a device can send, holds a script. All pages, the console included, show it as text. Only two files write raw HTML, and neither with words from outside |
| `tests/db/sign-in.test.ts`, `tests/db/two-factor.test.ts`, `tests/db/console.test.ts` | Too many tries to sign in, to reset, with a code, with a link and at the console wait or stop |
| `tests/db/ai-connector.test.ts`, `tests/e2e/ai-connector.spec.ts` | An assistant of the other company, without the role, with the switch off, of someone who was deactivated, with an old, copied or wrong key, a code used twice, a changed address, and from another site's page |
| Outside packages (`packages.yml`) | Known weaknesses of the packages of the website and of the Windows program. From "moderate" on, the check fails |

What an error of the live site says can come from a stranger, and Claude reads it to mend the error. So the work is split (`sentry-autofix.yml`). Where Claude writes, it can't run anything or reach the internet, and may write only in `src` and `tests/unit`. Where its code is tried, there is no key. The job that may push and merge never runs that code. `scripts/sentry/judge.ts` decides from the change alone, as git itself gives it, whether a person must look first. Only a few changed lines of an ordinary page, for an error in the usual words of a browser, go live without one. A change that repeats what an error said is stopped, because the repository is public. No preview is built of a change that waits.

## Helpers

| Helper | Answers |
|---|---|
| `app.my_user_id()` | Who is asking. Empty when the person isn't active, their session has ended, or a new password or a second step has to come first, which closes every table |
| `app.my_entity_id()` | Their customer |
| `app.can('alerts.view')` | Whether their role has this right. The rights are in `app.permissions` |
| `app.my_person_ids()` | The people they see: themselves, their teams and their viewing scope, minus exceptions. A reporting manager sees nobody extra |
| `app.my_scope_area_ids()` | The Areas in their viewing scope. A device with a person shows only when that person is in `my_person_ids()`. A device without one shows when its Area is here. On a shared device, each session, screenshot and alert follows its own person |
| `app.my_area_ids()`, `app.my_location_ids()`, `app.my_team_ids()` | The names they may read |
| `app.scope_person_ids(customer, scope)`, `app.scope_area_ids(customer, scope)` | What any scope covers, for rules |
| `app.my_device_ids()` | The devices they see, by the rule above, and multi-user devices on which someone they see has a Windows account. A device that has no Area yet shows to Super Admins and Admins only |
| `app.work_seat_free(customer)` | Whether one more Work login may be added. It holds the company's seats until the change is saved. Not open to anyone |
| `app.my_task_ids()`, `app.my_project_ids()` | The tasks and projects they see: their own, those of the people they see, and those of their teams' projects. Everything that hangs off a task goes by the first one |
| `app.viewers_of(task)` | Everyone who can see one task, for mentions. Not open to anyone |
| `app.budget_project_ids(person)` | The projects whose budget they may read: every one for Super Admins and Admins, and those of their teams or their own for others whose role has the right. An Employee has none |
| `app.budget_line(...)` | A budget as one reader may see it. Amounts used, and whether the money is used up, are left out for whoever may not read rates: by changing a timer they could find out what an hour costs |
| `app.next_number(customer, 'device')` | The customer's next number. Not open to anyone |
| `app.fingerprint(secret)` | What is kept of a key or a code. Not open to anyone |
| `app.write_audit(...)` | Adds an audit row. A contact detail that changed becomes "changed", and one typed into the note is hidden |
| `app.counted_customers()` | Where every usage total starts. It leaves out the demo company |
| `app.create_default_roles(customer)` | The five roles a new customer starts with, and who approves for each |
| `app.approvers_for(person)` | Who may approve something of this person, and whom it goes to. With nobody, it refuses with `no_approver`, which the first page that asks for an approval says as "No approver is set for this role. Ask your admin." Not open to anyone |
| `app.need_right(right)` | The person who asks, or `forbidden` |
