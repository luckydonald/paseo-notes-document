# Notes document

A plain text markdown notes editor, synced live between all Paseo clients.

## How it works

The plugin server on the daemon holds the note, merges concurrent edits with operational transformation and saves it as a markdown file.
Clients only ever send what changed, so an outdated client adds its edits to the current note instead of replacing it.
Typing which could not be sent yet is kept while the app runs, and delivered when the note is opened again.
Changes made to the file by agents or other editors show up in the open editors.

## Setup

No settings or accounts. `git` has to be installed on the daemon machine. Needs Paseo 0.19.2 or later.

## Where the data goes

- Sidebar "Notes": `$PASEO_HOME/plugin-data/notes-document/global.md`.
- Workspace in the main checkout, or outside of git: `.notes/root.md`.
- Workspace in a git worktree: `.notes/worktrees/<worktree name>.md` in the main repository.
- `.notes/index.md` is generated, manual changes to it are overwritten.

Nothing leaves the daemon and its connected clients. The cursors of other users are not shown.
