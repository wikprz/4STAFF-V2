# 4Staff — living spec (1:1 rebuild of the original PWA)

Original: vanilla-JS PWA (app.js, api.js, hours.js, requests.js, friends.js, config.js, sw.js) calling GIR Staff
(gotogir.com, MAPAL) directly from the browser + Firebase (auth, shared schedules, saved friends, chat).
Rebuild: React + TS → FastAPI → MongoDB. GIR is called ONLY by the backend (lib/gir.py). Dark iOS look, accent #8B2CF5.
User decisions: 4Staff account (Clerk email+password / Google) + stored GIR email+PIN (Fernet-encrypted, key GIR_CRED_KEY);
remove anything not in the original (no roles/approvals/manual hours); core first, extras later; MIGRATE Firebase data (pending service-account key).

## GIR endpoints proxied (lib/gir.py)
token: POST /IS/connect/token (password grant, client_id=mobile, client_secret=secret, gir_client=girstaff)
ShiftStaff/Shifts, TimeAttendance/AttendanceHistory?dateFrom, ShiftStaff/ShiftRequests?dateFrom&dateTo,
ShiftStaff/NewShiftRequest (POST, payload EmployeeId/BusinessDate/TypeOfRequest/ShiftRequestDate/ReasonRequest/State 0/IsNew true),
ShiftStaff/RemoveShiftRequest?date (DELETE), ShiftStaff/ColleaguesOnShift?date. 401 → transparent re-login with stored PIN.
TypeOfRequest codes: 11111 praca, 00000 wolne, <HHMM nie przed, >HHMM nie po, $HHMMHHMM zmiana od–do. State 0 oczekuje / 1 zatwierdzony / 2 odrzucony.

## API (/api)
GET /gir/status · POST/DELETE /gir/connect · GET /gir/data?date_from · GET /gir/requests?date_from&date_to ·
POST /gir/requests {dates[], type_code, reason, client_key} (per-date results, idempotent) · DELETE /gir/requests/{day} ·
GET /gir/colleagues?day · GET/PUT /settings · GET/PUT /share · POST /share/regenerate · GET/POST /friends · DELETE /friends/{code} ·
GET /chat?channel=team|friends · POST /chat · POST /gir/demo · GET /notes?month · PUT/DELETE /notes/{day}. Errors {detail, request_id, errors?}; X-Request-ID on every response.

## Collections
users, gir_accounts {user_id, email, pin_enc, access_token, expires_at, employee_id, employee_name},
profiles {user_id, settings{hourly_rate, bonuses{YYYY-MM:{bonusZl,groszki}}, medicover_active, medicover_pkg, features, accent_color,…}, share{enabled, share_pay, share_hours, code, last_sync}},
shared_schedules {code, owner_id, name, share_pay, share_hours, hourly_rate|null, shift_days, attendance, updated_at} (refreshed server-side on every GET /gir/data),
saved_friends {user_id, code, name}, chat_messages {id, channel, sender_uid, sender_name, sender_code, text, created_at},
request_batches (idempotency), audit_events (internal log of GIR connect/requests),
shift_notes {user_id, date, mood, text≤280, tags[], bingo[1–49, 25 always]}, demo_requests (demo-mode GIR requests).

## Frontend
Routes: / Godziny (live shift card, month switcher, Przepracowane/Zaplanowane/Razem + pay incl. premia/groszki/Medicover, tabs, colleagues dialog, copy text),
/requesty (calendar multi-select, templates, type, send per date, sent list with state + delete pending), /ekipa (my code + share toggles, add friend by code, friends list, chat team/friends polled 10s),
/ekipa/:code (friend month view; pay hidden unless share_pay), /ustawienia (rate, bonuses, Medicover, accent presets, feature flags, disconnect GIR, logout).
Pay = NetComputableTime/3600 × rate (worked) + planned shift duration × rate; worked dates hide planned shifts; past unworked shifts = "minęła".
Offline: banner + writes blocked; sw.js never caches /api.

## Demo mode / notes / Wrapped / PNG (phase 2, done)
Demo: POST /gir/demo marks gir_accounts {demo:true}; backend serves backend/data/demo.json (original buildDemoData) + buildDemoColleagues;
requests go to demo_requests, never to GIR. Notes button on worked shifts → mood (6), text, quick tags, 7×7 Shift Bingo (lines: rows/cols/diagonals).
Wrapped card (longest/avg/count, weekday chart, colleague ranking via /gir/colleagues per worked day). PNG export: week (Wt–Pn) or month canvas, download / Web Share.

## Firebase import (done — lib/firebase_import.py, lib/firestore_rest.py)
Project girstaff-ekipa, appId girstaff-counter-app. Read via Firestore REST + google-auth (NOT firebase-admin: protobuf pin conflict).
Runs once at backend startup when FIREBASE_SERVICE_ACCOUNT_JSON is set (marker meta._id="firebase_import"; delete it to re-run; idempotent).
Public data imported directly: shared_schedules (owner_id "fb:<uid>", imported:true), chat_messages (id "fb-<docId>", sender_uid "fb:<uid>").
Per-user data staged in fb_import {fb_uid, emails, gir_usernames, employee_ids, names, codes, share, settings, notes, saved_friends, claimed_by}.
Firebase users were mostly anonymous (307 auth users, 4 with email), so CLAIM uses GIR-verified identity: on POST /gir/connect →
claim(member, gir_email, employee_id, employee_name); on first 4Staff sign-in → claim by verified email. Claim merges all matching
identities: adopts the most-saved old share code (other old codes aliased in saved_friends and deleted), settings, friends, notes+bingo,
remaps chat/schedule ownership. GIR passwords from Firebase are NOT imported.

## Notifications / schedule changes / team compare (phase 3, done)
Browser Notification API like the original (no server push): hooks/useReminders.ts in AppShell — shift reminder N min before start
(settings.push_reminder_minutes, default 60), schedule-change notice, new team-chat message (polled 20s); dedupe keys in localStorage.
Schedule diff is server-side (lib/schedule_diff.py): every real GET /gir/data compares with schedule_snapshots → pending schedule_diffs
(added/removed/changed, today+) returned in GirData.schedule_diffs; banner on Godziny; POST /gir/schedule-diffs/dismiss. Demo never detects.
Ekipa → "Porównaj dzień" (components/TeamCompare.tsx): me + friends' shifts for a chosen day on a 6–24h timeline.

## Closed-app push / Swap finder / Earnings chart (phase 4, done)
Web Push (pywebpush + VAPID; key pair generated once into meta._id="vapid"). API: GET /push/config {public_key, devices} ·
POST /push/subscribe {endpoint https://…, keys{p256dh,auth}} · POST /push/unsubscribe {endpoint} · POST /push/test {sent} (409 w/o device).
Collections: push_subscriptions {endpoint unique, user_id, keys}, push_sent {key unique, TTL 30d} (dedupe), cron_runs {run_id unique, TTL 7d}.
Cron .emergent/crons.yml "push-tick" */15 → POST /api/cron/push-tick (Bearer WEBHOOK_CRON_SECRET, 202, idempotent per X-Webhook-Id, work in
BackgroundTasks): per subscribed non-demo user — refresh GIR shifts if snapshot >6h old (detect() → push "Zmiany w grafiku" when new diffs),
then push "Zbliża się zmiana" for shifts with now < start ≤ now+push_reminder_minutes (APP_TZ). schedule_snapshots.shifts = upcoming
[{id,start,end,job}]. Chat: POST /chat → background notify_chat: team → all subscribed users, friends → subscribed users who saved the
sender's code; sender excluded; respects push_chat_messages. sw.js 2.1.0 handles push + notificationclick (opens data.url).
Device with server push (localStorage 4staff_server_push_v1) skips in-app shift/chat notifications (no doubles). iPhone: installed PWA only.
Earnings chart (components/EarningsChart.tsx, Godziny): GET /gir/data?date_from=1st of 5 months back; per month computeMetrics with current
rate (+bonuses/Medicover); stacked worked + planned (current month); best month = most worked pay; Zarobki/Godziny toggle; hidePay → hours only.

## Live card 1:1 + "Razem z" + Kalendarz ekipy (phase 5, done)
API: GET /live {overrides[], manual[]} · PUT/DELETE /live/overrides/{day} {absent, start_time, end_time HH:MM} ·
PUT /live/manual/{day} {start_time, end_time, label} (cancels an absent override) · DELETE /live/manual/{day} (404 if none; also drops override).
Collections live_overrides / manual_shifts {user_id, date unique}. Server-side (original kept them in localStorage) so all devices agree.
components/LiveShift.tsx = port of renderLiveShiftBanner: active (incl. 12h "nalicza" until GIR records) / next / "Nie ma Cię dziś";
buttons ✏️ Godziny (edit dialog: save, 🚫 Nie idę, Przywróć z grafiku), 🚫 Nie idę / 🗑️ Usuń (manual), Notatka; "+ Dodaj do kafelka" below.
Manual shifts appear ONLY on the live card (as original getLiveOnlyShiftDays). computeMetrics applies overrides: edited hours → "skorygowano",
absent → type "removed" (red card + Przywróć); planned list items have a trash (= Nie idę) and a note button.
"Razem z <Imię N.> HH:MM–HH:MM" chips (lib/metrics overlapsOn: attendance wins over planned) on live card + list; friend view shows "Razem z Tobą".
Push/client reminders skip absent days and use corrected hours.
Ekipa → components/FriendsCompare.tsx (replaced TeamCompare): month switcher, chips Wszyscy/✓person, tabs Wspólne zmiany / Wspólne wolne /
Kalendarz ekipy (7-col grid, initials badges, legend, click day → "Oś czasu dnia" 07–23 timeline).

## Phase 6 (done): favourites, Ukryty, avatars, renames
GET /favorites {ids} · PUT/DELETE /favorites/{colleague_id} (profiles.favorite_colleague_ids). Feature flag favoriteColleagues (default on).
Colleagues dialog: GIR photo (Image: URL/base64, fallback initials), TY / ULUBIONY / yellow "Ukryty" badges, ★ toggle, sort me→fav→start.
/gir/colleagues sets Hidden (GIR returned no name) + Alias (name from EMPLOYEE_ALIASES: Jakub Tomaszewski, Monika Jędryka, Sandra Proń);
real names cached in colleague_names {id,name,surname}. Hours list: orange "★ Imię N. HH:MM–HH:MM" chips (colleagues fetched per shown day
only when someone is ★). Friend.full_name: FRIEND_FULL_NAME_BY_CODE > multi-word name > unique first-name match (colleague_names + aliases)
→ "Razem z Jagoda S.". Chat quick button "🏃 Zwalniam się" posts "Zwalniam się" to the current channel.
UI renames: Requesty→Wnioski (routes stay /requesty), Ekipa→Znajomi (routes stay /ekipa), Shift Bingo→Bingo zmiany. "Szukam zastępstwa" removed.

Clerk UI in Polish: @clerk/localizations plPL on ClerkProvider ("Development mode" ribbon = Clerk dev instance, gone on production keys).
List: several non-worked shifts on one day merge into one card (MonthView mergeSameDay): "7 SER/8 KIT", "11:00–15:00/15:00–22:00", summed h/pay, split colour bar.

Live card with 2+ shifts a day: range "10:00 – 14:30 / 15:00 – 22:00", all job badges, parts row with "☕ przerwa HH:MM–HH:MM · Xh Ym"
(or "bez przerwy"); "nalicza" overtime only after the day's last part. Avatars: GIR Image is raw base64 (JPEG starts "/9j/") — base64
check runs before the relative-path check. Bingo colours: FREE green, marked = accent, completed lines gold.

## Not yet ported
ICS export, bg tint slider.
