# Changelog

## 2026-12-03
- Up next offers **Export for Family Team Sheet**. One JSON file carries the family's schedule,
  profiles, clubs and available logos to the phone app. The download becomes available after all board collections load.

## 2026-10-29
- "Fill in from a message" finds every event in a message (up to 6) and lists them; save them one by one in the form or with "Save all".
- Each found event is matched against the board (same kid, within 3 days, same club / type / words in the title or place). A good match is pre-selected under "Save to: Update …", so a corrected time, date or place updates the existing event instead of adding a copy. Going / Not going and attached files are kept.
- New "Link" field in the add and edit forms, shown on the event as a "Match program" or "More info" button.
- `scripts/preview.py`: tests can set `window.__fillReply` to fake Claude's answer and read `window.__mockDB`.

## 2026-10-26
- Event details: "Where" opens Google Maps directions, plus a Directions button. New optional `infoUrl`/`infoLabel` fields show a button such as "Match program"; the calendar sync puts both links in the calendar entry, and the Gmail sync asks for full street addresses.
- Timetable import: a one-off day (e.g. a class party on one date) no longer wipes the weekly timetable. "Replace the current schedule" is only pre-ticked, and only applied, when the import itself contains weekly rows.
- Scheduled syncs failed from 21 Oct on the account usage limit; a week of email and both calendars were caught up by hand.

## 2026-10-20
- Board can be shared by invitation again: no `data:` URLs left in the page (logos stored as base64 and turned into blob: URLs at runtime; select arrow drawn from script). The build refuses to produce a page with a `data:` URL. No visible change.
- `assets` capability (attaching screenshots to events) turned off.
- Add event: the "Screenshot" button is back without `assets`. The screenshot is read by "Fill in from a message" (also by pasting or dropping it) but not stored with the event.

## 2026-10-19
- Calendar sync also copies one parent's work shifts into a separate shared calendar ("<name> – work") for the next 90 days, one entry per working day and no reminders of their own, so only that parent's notification settings apply.

## 2026-10-13
- Gmail sync now opens club news links (Svenskalag "har publicerat en nyhet" mails only carry a link) and applies corrected times or places to the existing event. Triggered by a coach correcting a tournament's meeting time in a news post the sync had skipped.

## 2026-10-12
- Events without a club (e.g. added by hand) borrow the kid's club for the sport named in the title, so they get the club logo; new events are saved with that club.
- "Fill in from a message" now asks for the kid's club for that sport instead of leaving it empty.

## 2026-10-11
- `private.example/` (like `.env.example`): fictional `family.json`, `logos.json`, `league_games.txt` and a README describing every field. The build now reads `logos.json` from the config's folder.
- README screenshots of the real board with names, places, clubs and logos blurred (`scripts/screenshots.py`).
- Repository made reusable and safe to publish. Personal details moved to `private/family.json` (ignored by git). The board and task prompts are now templates filled in by `scripts/build_board.py`.
- New: `scripts/check_private.py` (leak check), `scripts/preview.py` (open the board locally with an in-memory stand-in for Claude), fictional example data (`config/sample-db.json`).
- Kid and adult colour variables renamed to neutral names (`--k1`, `--k2`, `--a1`, `--a2`); no visible change.
- Club logos moved out of the repository (`private/logos.json`).

## 2026-10-10
- Shared Google calendar: first week added by hand; new scheduled task "calendar sync" (twice a day, rolling 7 days).
- Training reminders set to 1 hour.
- Both sync tasks moved to Sonnet; weekly Opus audit added for two weeks.
- Repository created.

## 2026-10-09
- Logos inlined into the page: a separate `logos.json` made the board "Forbidden" for a parent it was shared with.
- Logos shown next to titles, with the kid's circle kept.
- Club logos for about 600 Swedish handball, basketball and volleyball clubs, with opponents' logos on match days.
- Colours: one strong colour per kid and per adult; darker kid circles in light mode.
- Next up card: solid in the kid's colour.
- Possible league days show the Going / Not going answer instead of "Possible".
- School & work view (timetables, holidays, work shifts), reworked Up next, cancel or remove events, skip or switch weekly sessions.

## 2026-10-08
- Redesign "A + B": Up next feed on phones, two-lane week grid on desktop, light/dark themes.
- Going / Maybe / Not going made visible in Week, Month, Next week and to-dos.
- Add event with "Fill in from a message" (text or screenshot) and attachments; forwarding to a `+board` email alias.
- League match days added as possible match days.
- Missing weekly trainings fixed (coach emails now read in full).
- First board and twice-daily Gmail sync.
