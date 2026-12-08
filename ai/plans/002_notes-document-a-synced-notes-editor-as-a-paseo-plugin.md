# Notes document: a synced notes editor as a Paseo plugin

## Context

`ai/initial.md` asks for a Paseo plugin with a notes editor, one synced file per workspace, editable by several clients at once like Google Docs, with fully native text editing on iOS.
Paseo runs plugin server code natively as a Node subprocess with RPCs and event streams, so no FastAPI is needed.

## Where notes live

| Opened from                          | File                                                                |
|--------------------------------------|---------------------------------------------------------------------|
| Sidebar screen (no workspace)        | `$PASEO_HOME/plugin-data/notes-document/global.md`                  |
| Workspace in the main checkout       | `<repo root>/.notes/index.md`                                       |
| Workspace in a git worktree          | `<main repo>/.notes/worktrees/<git worktree name>.md`               |
| Workspace outside of git             | `<workspace dir>/.notes/index.md`                                   |

- The server resolves the path from the workspace id, clients never send paths.
- Workspaces which resolve to the same file share one live document.
- The file is created on the first edit, not by merely opening the panel.
- `.gitignore` of the target repo is not touched.

## Layout

The plugin goes into `plugin/`, so it does not collide with the folders and ignore rules of `base`.

```text
plugin/
  paseo-plugin.json      id "notes-document", requires paseo >=0.19.0
  index.client.tsx       sidebar item + screen, workspace panel (tab and explorer), command center item
  index.server.ts        RPC + subscription handlers, cleanup
  client/editor.tsx      the TextInput editor and its status line
  client/session.ts      client sync state machine (React free, testable)
  server/location.ts     workspace id -> notes file path (git rev-parse)
  server/document.ts     in-memory document, revisions, subscribers, saving, file watching
  shared/ot.ts           plain text operations: apply, compose, transform, diff
  shared/protocol.ts     zod contracts: defineSubscription + defineRpc
  tests/
  OVERVIEW.md
```

Scaffold with `paseo plugin init`, then replace the greeting example.

## Sync

Server authoritative operational transformation, with no third party dependency in the client bundle.
A CRDT library like Yjs is avoided, because whether it bundles and gets secure randomness on React Native is unverified.

- `notes.watch` (subscription): first a snapshot `{epoch, revision, text}`, then every operation `{revision, op, opId}` in order, including the sender's own as its acknowledgement.
- `notes.submit` (RPC): `{target, epoch, baseRevision, opId, op}`. The server transforms against the history since `baseRevision`, applies, broadcasts. Repeated `opId`s are ignored.
- Client states: synchronized, awaiting acknowledgement, awaiting with buffered edits.
- Reconnect, plugin reload or too old revision: three way merge of the last acknowledged text, the local text and the new snapshot, so offline typing is not lost.
- Saving: debounced, atomic (temp file + rename), flushed on plugin cleanup.
- External edits (an agent or editor changing the `.md` file) are watched, turned into an operation and broadcast.

## Editor on iOS

- A plain multiline React Native `TextInput`, so spacebar cursor dragging, selection handles and the copy and paste menu are the system ones.
- No custom text rendering and no gesture handlers on top of it.
- Remote changes move the cursor and selection along with the text (`transformIndex`), restored with `setSelection`.
- While the user is typing or adjusting the selection, remote changes are held back for a short idle window (about 400 ms), so autocorrect, IME composition and handle dragging are not interrupted. Held back operations keep being transformed against local edits.
- Keyboard avoidance, so the cursor line is not hidden.
- Theme colors only, `layout.compact` padding.

Out of scope: showing other people's cursors (a native `TextInput` cannot draw them) and rich text or markdown preview.

## Process

- Load `/commit-with-lplp-style` and `/code-style` before writing code, and commit after each completed step.
- Copy this plan into `ai/plans/`.
- Overwrite `CLAUDE.md` with project guidance, as the base asks for, and add a short `README.md`.
- Paseo docs are already saved under `ai/references/https/paseo.sh/` via `scripts/download_ref.py --no-ide`.

Steps: scaffold, `shared/ot.ts` with tests, server, client session with tests, editor UI, docs.

## Verification

1. Unit tests, including a randomized convergence test: several simulated clients with delayed delivery must end with identical text, matching the server.
2. Tests for path resolution against a temporary repo with a worktree, and for external file edits.
3. `npm run typecheck`, then the DOM audit `rg` from the plugin skill on `client/`.
4. `paseo plugin install <repo>/plugin` into the local daemon, check `paseo plugin ls` shows `running` and `paseo plugin logs notes-document` is clean.
5. Two browser tabs on the app: type in both at once, edit the `.md` file on disk, reload the plugin while typing.
6. On a real iPhone (only you can do this): spacebar cursor drag, selection handles, copy and paste, autocorrect, and typing while the desktop edits the same note.
