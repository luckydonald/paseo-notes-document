This is a newly bootstrapped repo, using `base/base` to get started quickly. Here's what we'll gonna build,
please follow /commit-with-lplp-style and /code-style along the way.
Also, if not done already, please enable /plan mode for this.

To run it in the agent you may use `@ai/initial.md`.

# Initial plan

Add a Paseo plugin which creates a file editor UI, having a synced file per workspace for notes.
It must work with multiple Paseo clients at the same time, just like multiple clients can change a google docs.
It must work with iOS paseo clients (react native) and still provide proper text selection, carret navigation (moving the cursor by dragging over the spacebar), and natively select text with the drag handles, copy & paste it as you would expect.
The server shall by FastAPI or something, if there's not something Paseo can run natively already.


