# Importing a family's board

`import.mjs` creates a Team Sheet household from either of these:

- **The old claude.ai board.** You need its data plus the family's `private/family.json`.
  Events, to-dos, weekly sessions, clubs, the school and work timetable, and breaks keep
  their ids. Kids and adults keep the ids that the data uses.
- **A Team Sheet export** (Settings → Your data → Download everything). This restores a
  household from a backup.

The sync log and Needs review items aren't imported. The server writes those itself.

## 1. Get the old board's data

In a Claude conversation that can open the board, ask it to list each of the board's
collections into one folder, one file per document: **events, todos, routine, clubs,
timetable and breaks**. This uses ArtifactData "list" with `out_dir`, the same dump that
`scripts/preview.py` and `scripts/calendar_plan.py` read. The result looks like this:

```text
board-dump/
  events/ev-20261205-northside-cup.json
  routine/r-northside-tue.json
  …
```

Keep the folder out of the repository. It holds the family's data.

## 2. Check it without writing anything

From `app_code/`:

```bash
node tools/migrate/import.mjs --dump ../board-dump --family ../private/family.json --dry-run
```

This lists the household, its people and the number of documents in each collection. It
stops if something refers to a person who isn't on the board.

## 3. Import

The owner signs in to Team Sheet once first. They can stop at "Set up your family".
Then, with Google credentials for the project
(`gcloud auth application-default login`):

```bash
node tools/migrate/import.mjs --dump ../board-dump --family ../private/family.json \
  --owner parent@example.com --project <firebase-project-id>
```

- `--me <person id>`: who the owner is on the board. By default it is the adult whose name
  matches the owner in `family.json`.
- `--into <household id>`: replaces the people and board of an existing household the owner
  has, instead of creating a new one. Use it to import a newer dump during the trial run
  next to the old board. Members, the forwarding address and settings changed in the app
  stay.
- A restore from an export needs only `--dump team-sheet-export.json` (no `--family`).

To try it locally first, start the emulators (`npm run emulators`), sign in at
http://localhost:5173 with `npm run dev:emulator`, and run the import with
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` and
`--project demo-teamsheet`.

## Then

- Invite the other parent from Settings → Who can see it. They join as the adult the link
  names, or as a new person on the board.
- While both boards run side by side, keep notifications off in one of them. Otherwise
  every reminder arrives twice.
