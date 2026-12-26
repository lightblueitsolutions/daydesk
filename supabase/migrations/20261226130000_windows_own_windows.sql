-- More of the windows that Windows opens by itself (docs/03-screens.md S71): its message about the paging file, its box for
-- choosing a file, the settings of a printer, and the report after a crash. The Windows program never asks about them, but a
-- rule that only tells still named them as something outside a profile. Nothing else changes in this function, and no stored
-- row is touched.

set local lock_timeout = '20s';

/** Windows' own parts, DayDesk, and a browser that shows no website: nobody chose to use them, so they are never "outside" a list. */
create or replace function app.is_everywhere(kind text, name text) returns boolean
language sql stable set search_path = '' as $$
  select case kind
    when 'site' then lower(name) ~ '(^|\.)daydesk\.in$' or name !~ '\.'
    else lower(name) like 'daydesk%' or exists (
      select from (values (app.tidy_app(name))) t (said) left join app.app_aliases a on a.said = t.said
      where coalesce(a.app, t.said) = any ('{windows explorer,lockapp,"windows default lock screen",search,searchhost,searchapp,searchui,start,
        "windows start experience host","windows shell experience host",shellexperiencehost,shellhost,startmenuexperiencehost,"application frame host",
        "windows input experience",textinputhost,"credential manager ui host","windows security",
        "windows security notification icon","windows logon user interface host",logonui,"consent ui for administrative applications",consent,
        "user accounts control panel",settings,"immersive control panel","windows control panel","control panel",control,"task manager","microsoft management console","windows installer",
        "windows® installer","windows host process (rundll32)",rundll32,"runtime broker","com surrogate","pick an app",openwith,"print driver host for applications",
        "printer queue",printui,"on-screen keyboard","accessibility on-screen keyboard",magnifier,"screen magnifier",narrator,"screen reader",
        "utility manager","windows update","unknown",
        "change computer performance settings",systempropertiesperformance,"change computer settings",systempropertiescomputername,
        "change printing settings","file picker ui host",pickerhost,"user account control panel host","windows problem reporting",werfault,
        "google chrome","microsoft edge",firefox,brave,"brave browser",opera,"opera internet browser",vivaldi,chromium,arc,"internet explorer"}'::text[]))
  end;
$$;
