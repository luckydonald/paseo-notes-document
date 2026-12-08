# Notes document

A [Paseo](https://paseo.sh) plugin with a notes editor, synced live between all clients, one markdown file per workspace.

What it does and where the notes are stored is described in [`plugin/OVERVIEW.md`](./plugin/OVERVIEW.md).

## Install

```bash
cd plugin
yarn install
paseo plugin install "$PWD"
```

## Develop

```bash
cd plugin
yarn typecheck
yarn test
paseo plugin reload notes-document
paseo plugin logs notes-document
```
