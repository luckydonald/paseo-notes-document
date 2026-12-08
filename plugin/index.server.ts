import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { globalLocation, type NoteLocation, workspaceLocation } from "./server/location";
import { NoteStore } from "./server/store";
import { submitNote, type Target, watchNote } from "./shared/protocol";

export default function contribute(server: PluginServerContext) {
  const store = new NoteStore();

  async function locate(target: Target, paseo: PluginHandlerContext["paseo"]): Promise<NoteLocation> {
    if (target.kind === "global") return globalLocation();
    const workspace = paseo.workspaces.ref(target.workspaceId);
    await workspace.refresh();
    if (!workspace.directory) throw new Error(`Unknown workspace ${target.workspaceId}.`);
    return workspaceLocation(workspace.directory);
  }

  // The subscription stays open as long as this promise is pending.
  server.handle(watchNote, async ({ target }, { paseo, push, signal }) => {
    const document = await store.open(await locate(target, paseo));
    await document.sync();
    if (signal.aborted) return store.release(document);
    await new Promise<void>((resolve, reject) => {
      const leave = (): void => {
        unsubscribe();
        store.release(document);
      };
      const unsubscribe = document.subscribe((event) => {
        push(event).catch((error) => {
          leave();
          reject(error);
        });
      });
      signal.addEventListener(
        "abort",
        () => {
          leave();
          resolve();
        },
        { once: true },
      );
    });
  });

  server.handle(submitNote, async (input, { paseo }) => {
    const document = await store.open(await locate(input.target, paseo));
    const accepted = document.submit(input);
    if (document.subscriberCount === 0) store.release(document);
    return { accepted };
  });

  return () => store.close();
}
