# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A Paseo plugin in `plugin/`: a collaborative plain text notes editor.
See `README.md` for the commands and `plugin/OVERVIEW.md` for the behaviour.
The Paseo plugin docs are saved under `ai/references/https/paseo.sh/`.

## Architecture

- `plugin/shared/ot.ts`: operational transformation. Server and client must pass the client operation as the first argument of `transform`, which decides who wins a tie.
- `plugin/server/`: the authoritative documents, saving, file watching, path resolution and the generated `.notes/index.md`.
- `plugin/client/session.ts`: the client sync state machine, free of React so it is tested against the real server document.
- `plugin/client/editor.tsx`: deliberately a plain `TextInput`, so iOS keeps its native cursor, selection and clipboard behaviour. Do not replace it with custom text rendering or add gesture handlers.

## Rules

- Client code runs on iOS: only React Native primitives, no DOM, no third party packages.
- Use Yarn 4 (`nmMode: hardlinks-global`), not npm.
- After changes run `yarn typecheck`, `yarn test` and `paseo plugin reload notes-document`.
