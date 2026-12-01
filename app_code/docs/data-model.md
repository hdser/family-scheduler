# Household data model

Every household is private and lives under `families/{fid}`. The board's own collections
keep the fields and ids described in `../../docs/data-model.md`.

| Path | What | Written by |
|---|---|---|
| `users/{uid}` | `name`, `defaultFamilyId`, `notify` (`reminders`, `changes`: on unless turned off; viewers only if turned on) | the person |
| `users/{uid}/devices/{id}` | `token` (push), `platform`, `userAgent`, `updatedAt` | the person's phones |
| `families/{fid}` | `name`, `timezone` (IANA), `locale`, `ownerUid`, `sample`, `createdAt` | owner and adults |
| `families/{fid}/members/{uid}` | `role` (`owner`, `adult`, `viewer`), `personId`, `name`, `email` | the owner, once, when creating; invitations later (server) |
| `families/{fid}/people/{pid}` | `kind` (`kid`, `adult`), `name`, `initial`, `colour`, `order` | owner and adults |
| `families/{fid}/events`, `todos`, `routine`, `clubs`, `timetable`, `breaks` | as in the board; every change adds `updatedBy`; an event's Going / Maybe / Not going also saves `attendBy` (the answering parent's person id) | owner and adults (email intake later) |
| `families/{fid}/meta/*` | sync log and similar | server only |
| `families/{fid}/feeds/{sha256 of secret}` | `kind` (`family`, `work`), `personId`, `label`, `createdBy`, `createdAt`, `lastFetchedAt` (link: `/api/ics/<fid>.<secret>.ics`) | server only (members can see them) |
| `families/{fid}/review/*` | proposed changes waiting for a parent ("Needs review", step 3) | server only |
| `invites/{code}` | `fid`, `role` (`adult`, `viewer`), `personId`, `createdBy`, `expiresAt` (single use, 7 days) | server only |
| `widgetCodes/{code}` | `fid`, `uid`, `expiresAt` (one-time, 10 minutes) | server only |
| `widgetTokens/{sha256 of key}` | `fid`, `uid`, `device`, `createdAt`, `lastUsedAt` | server only |
| `reminders/{fid}_{hash}` | `fid`, `kind` (`reminder`, `change`), `key`, `fireAt`, `until`, `title`, `body`, `url`, `tag`, `sentAt`, `skipUid` | server only |
| `usage/{fid}_{YYYYMM}` | `reads`, `limit`, `inputTokens`, `outputTokens`, `images` | server only |

Times stay household wall-clock strings (`YYYY-MM-DDTHH:MM`, or `YYYY-MM-DD` for all-day),
interpreted in `families/{fid}.timezone`.

Settings the board reads from `families/{fid}`: `name`, `timezone`, `forwardAddress`, `area`,
`fillContext`, `examples`, `league`, `clubs` (see `web/src/demo/household.json` for the sample).

Still to come: a short change history per event (step 3, with email intake).
