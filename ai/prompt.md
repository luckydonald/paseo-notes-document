# AI query log file

#### General AI development guidelines:
- You may refer to `ai/refrences` for code examples of other plugins or extra documentation provided for this task.
- When writing code, follow these guidelines:
  - Always prefer the early-return pattern to reduce nesting of `if`s, etc.
  - Similarly, prefer `if …` -> `continue`/`return`/`break` early in loops over large nested blocks.
- Language/stack-specific style constraints (Vue/TS frontend, Python backend, …), including test-writing expectations, now live in the `code-style` skill under `ai/skills/code-style/references/` — apply those instead of repeating them here.
- Remember to update the `/CHANGELOG.md` and `/README.md` if existent (including other pre-existing documentation).
- If you want to write Markdown summaries of the task you just did (only if specifically asked for by the user!) write those to `ai/summaries/` folder, and never into the root folder.
  - However, usually you don't need to write Markdown summaries.
- Please prefer to use the read file tool over weird constructs with `cat` etc. Terminal should not be needed for searches most of the time, either.

----

#### Previous user prompts:

❯ Implement [@`ai/initial.md`](./initial.md)

❯ Fetch Paseo via the `./script/fetch_ref 'url' --no-ide` command.

❯ Question answered.
> <details><summary>
>
>> 1. Where should each workspace's notes file live? The Paseo plugin server runs Node natively, so no FastAPI is needed either way.
>
> (click to expand)
>
> </summary>
>
>> **Notes file** (1/1) <kbd>Single Select</kbd><br>
>> Where should each workspace's notes file live? The Paseo plugin server runs Node natively, so no FastAPI is needed either way.
> - [ ] 1\. Paseo data dir (Recommended)
>   - _~/.paseo/plugin-data/notes-document/<workspaceId>.md. Never shows up in git, survives removing a worktree. Agents only see it if given the path._
> - [ ] 2\. Inside the workspace
>   - _A NOTES.md file in the workspace folder. Agents and editors can read and change it (the plugin watches it), but it shows in git status and is lost with the worktree._
> - [x] 3\. _Type something:_
>   - > Both*: Paseo data dir if you open a window from the sidebar which is not related to any workspace. Otherwise the workspace, but for git subtrees it's stored in the main repo, at `.notes/index.md` for non-worktree, otherwise `.notes/worktrees/${WORKTREE}.md`.
>
> </details>
>

❯ Rename `index.md` to instead `root.md`, and automatically have `index.md` be a list of files. It would be simply build from a dir scan each after writing (debounced and single one of those at a time, if it gets slow as the list goes long or the hdd is slowass).
It could look like this:
```index.md
# Notes
- [`root.md`](./root.md)
- `worktrees/`
  - [`some-worktree-name-idk.md`](./worktrees/some-worktree-name-idk.md)
  - [`mangos-are-yummy-fruits-what-am-i-doing-here.md`](./worktrees/mangos-are-yummy-fruits-what-am-i-doing-here.md)
```

❯ Add a commented out disclaimer about the index file being auto-generated. Monofont for the editor.

❯ Plan accepted.

❯ Install the plugin to paseo once done.

❯ Switch to yarn and use the global symlinked (hardlinked?) node_modules approach to save disk space.

❯ Yarn 4 obviously.

❯ Create a github repo which can be public and push.
Also the saved state footer bar is taking up half of the screen, instead of just the minimal needed space. Also put the saving/saved last, and the filepath first, so it doesn't wobble when switching states.

❯ Make sure a stale client does not override the whole file. That is why you should only sync the actual changes and not the file itself. That way if you enter something into a very old version of the file, it will at least though that line to the new version at some point somewhere. So proper changes made algorythm, no full file sync.

