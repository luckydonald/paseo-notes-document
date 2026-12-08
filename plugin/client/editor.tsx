import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Platform, Text, TextInput, View } from "react-native";
import { submitNote, type Target, watchNote } from "../shared/protocol";
import { NoteSession, type SessionOptions } from "./session";

const MONOSPACE = Platform.OS === "ios" ? "Menlo" : "monospace";

const createId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export interface NoteEditorProps {
  target: Target;
  theme: PluginTheme;
  compact: boolean;
  onUnsavedChange?: (unsaved: boolean) => void;
}

/** How many points of the view the on screen keyboard hides. */
function useKeyboardOverlap(view: React.RefObject<View | null>): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    // Measured in window coordinates, as the panel can start anywhere on screen.
    const show = Keyboard.addListener("keyboardWillChangeFrame", ({ endCoordinates }) => {
      view.current?.measureInWindow((_x, y, _width, height) => {
        setOverlap(Math.max(0, y + height - endCoordinates.screenY));
      });
    });
    const hide = Keyboard.addListener("keyboardWillHide", () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [view]);
  return overlap;
}

export function NoteEditor({ target, theme, compact, onUnsavedChange }: NoteEditorProps) {
  const submit = useRpc(submitNote);
  const [attempt, setAttempt] = useState(0);

  const options: SessionOptions = {
    submit: (input) => submit({ target, ...input }),
    resync: () => setAttempt((value) => value + 1),
    createId,
  };
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [session] = useState(
    () =>
      new NoteSession({
        submit: (input) => optionsRef.current.submit(input),
        resync: () => optionsRef.current.resync(),
        createId,
      }),
  );

  const [text, setText] = useState("");
  const [state, setState] = useState(session.state);
  const input = useRef<TextInput>(null);
  const container = useRef<View>(null);
  const focused = useRef(false);
  const restoreSelection = useRef(false);
  const overlap = useKeyboardOverlap(container);

  useEffect(() => {
    session.attach();
    const offText = session.onRemoteText(() => {
      restoreSelection.current = focused.current;
      setText(session.text);
    });
    const offState = session.onState(() => setState(session.state));
    return () => {
      offText();
      offState();
      session.dispose();
    };
  }, [session]);

  // A new value moves the cursor, so put it back where it belongs.
  useLayoutEffect(() => {
    if (!restoreSelection.current) return;
    restoreSelection.current = false;
    input.current?.setSelection(session.selection.start, session.selection.end);
  }, [session, text]);

  useEffect(() => onUnsavedChange?.(state.unsaved), [onUnsavedChange, state.unsaved]);

  const subscription = useSubscription(watchNote, { target, attempt }, (event) => session.receive(event));

  // Reconnect after the plugin was reloaded or the connection failed.
  const lost = subscription.status === "error" || subscription.status === "closed";
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setAttempt((value) => value + 1), 3000);
    return () => clearTimeout(timer);
  }, [lost, attempt]);

  const onChangeText = useCallback(
    (value: string) => {
      session.edit(value);
      setText(value);
    },
    [session],
  );

  const styles = useMemo(() => {
    const padding = compact ? 12 : 20;
    return {
      container: { flex: 1, backgroundColor: theme.colors.surface0 },
      input: {
        flex: 1,
        padding,
        color: theme.colors.foreground,
        fontFamily: MONOSPACE,
        // 16 keeps iOS browsers from zooming in on focus.
        fontSize: compact ? 16 : 14,
        textAlignVertical: "top" as const,
      },
      status: {
        paddingHorizontal: padding,
        paddingVertical: 4,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
        color: lost ? theme.colors.statusWarning : theme.colors.foregroundMuted,
        fontSize: 12,
      },
    };
  }, [theme, compact, lost]);

  const status = lost
    ? `Not connected, retrying.${subscription.status === "error" ? ` ${subscription.error.message}` : ""}`
    : !state.ready
      ? "Loading…"
      : `${state.unsaved ? "Saving…" : "Saved"} · ${state.path}`;

  return (
    <View ref={container} style={[styles.container, { paddingBottom: overlap }]}>
      <TextInput
        ref={input}
        accessibilityLabel="Notes"
        multiline
        scrollEnabled
        value={text}
        editable={state.ready}
        onChangeText={onChangeText}
        onSelectionChange={({ nativeEvent }) => session.select(nativeEvent.selection)}
        onFocus={() => (focused.current = true)}
        onBlur={() => (focused.current = false)}
        placeholder={state.ready ? "Write your notes here." : ""}
        placeholderTextColor={theme.colors.foregroundMuted}
        selectionColor={theme.colors.accent}
        autoCapitalize="sentences"
        style={styles.input}
      />
      <Text numberOfLines={1} ellipsizeMode="head" style={styles.status}>
        {status}
      </Text>
    </View>
  );
}
