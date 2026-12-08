import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
  PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { NoteEditor } from "./client/editor";
import type { Target } from "./shared/protocol";

const GLOBAL: Target = { kind: "global" };

function GlobalNotes({ theme, layout, host }: PluginScreenProps) {
  return <NoteEditor key={host.id} sessionKey={host.id} target={GLOBAL} theme={theme} compact={layout.compact} />;
}

function WorkspaceNotes({ theme, layout, host, workspaceId, tab }: PluginWorkspacePanelProps) {
  const target = useMemo<Target>(() => ({ kind: "workspace", workspaceId }), [workspaceId]);
  return (
    <NoteEditor
      key={workspaceId}
      sessionKey={`${host.id}/${workspaceId}`}
      target={target}
      theme={theme}
      compact={layout.compact}
      onUnsavedChange={tab.setModified}
    />
  );
}

function NotesItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="NotebookPen"
      active={currentScreen?.screenId === "notes"}
      onPress={() => openScreen({ screenId: "notes" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "notes", title: "Notes", Component: GlobalNotes });
  client.addSidebarHeaderItem({ id: "notes", title: "Notes", Component: NotesItem });
  client.addWorkspacePanel({
    id: "workspace-notes",
    title: "Notes",
    icon: "NotebookPen",
    locations: ["workspace", "explorer"],
    Component: WorkspaceNotes,
  });
  client.addCommandCenterItem({
    id: "open-workspace-notes",
    title: "Open workspace notes",
    icon: "NotebookPen",
    context: "workspace",
    onSelect({ workspaceLayout }) {
      workspaceLayout.open({ panelId: "workspace-notes" });
    },
  });
  return () => {};
}
