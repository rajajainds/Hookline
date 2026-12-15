function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable === true ||
    el.getAttribute?.("contenteditable") === "true"
  );
}

/**
 * Prevent casual text selection, context-menu inspection, copy/view-source,
 * and common DevTools keyboard shortcuts while preserving normal input editing.
 */
export function installInspectionGuard(): () => void {
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
  };

  const onSelectStart = (event: Event) => {
    if (!isEditableTarget(event.target)) {
      event.preventDefault();
    }
  };

  const onClipboard = (event: ClipboardEvent) => {
    if (!isEditableTarget(event.target)) {
      event.preventDefault();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const ctrlOrMeta = event.ctrlKey || event.metaKey;

    const isF12 = event.key === "F12" || event.code === "F12";
    const isDevToolsCombo =
      (event.ctrlKey && event.shiftKey && ["i", "j", "c", "k", "e"].includes(key)) ||
      (event.metaKey && event.altKey && ["i", "j", "c", "u"].includes(key));
    const isViewSourceOrSave = ctrlOrMeta && (key === "u" || key === "s");
    const isSelectAllOutsideInput =
      ctrlOrMeta && !event.shiftKey && key === "a" && !isEditableTarget(event.target);

    if (isF12 || isDevToolsCombo || isViewSourceOrSave || isSelectAllOutsideInput) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  window.addEventListener("contextmenu", onContextMenu, { capture: true });
  document.addEventListener("selectstart", onSelectStart, { capture: true });
  document.addEventListener("copy", onClipboard, { capture: true });
  document.addEventListener("cut", onClipboard, { capture: true });
  window.addEventListener("keydown", onKeyDown, { capture: true });

  return () => {
    window.removeEventListener("contextmenu", onContextMenu, { capture: true });
    document.removeEventListener("selectstart", onSelectStart, { capture: true });
    document.removeEventListener("copy", onClipboard, { capture: true });
    document.removeEventListener("cut", onClipboard, { capture: true });
    window.removeEventListener("keydown", onKeyDown, { capture: true });
  };
}
