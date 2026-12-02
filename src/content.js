// Swaps Enter / Shift+Enter in chat inputs:
//   Enter       -> newline (the site never sees a plain Enter, so it does not send)
//   Shift+Enter -> send    (the site receives a synthesized plain Enter)
//
// The listener is registered on window in the capture phase at document_start,
// so it runs before any handler the page registers on the document or the input.
(() => {
  "use strict";

  // keyCode 229 is reported while an IME is processing the key (e.g. the Enter
  // that confirms Japanese conversion). Such keys must never send or be altered.
  const IME_PROCESS_KEY_CODE = 229;
  const ENTER_KEY_CODE = 13;

  const isComposing = (event) =>
    event.isComposing || event.keyCode === IME_PROCESS_KEY_CODE;

  const isTextArea = (el) => el instanceof HTMLTextAreaElement;

  const isChatInput = (el) =>
    isTextArea(el) || (el instanceof HTMLElement && el.isContentEditable);

  const dispatchEnter = (target, { shiftKey }) => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        keyCode: ENTER_KEY_CODE,
        which: ENTER_KEY_CODE,
        shiftKey,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
  };

  const onKeyDown = (event) => {
    // Synthetic events (including the ones we dispatch below) are left alone,
    // which also prevents us from re-handling our own events.
    if (!event.isTrusted || event.key !== "Enter" || isComposing(event)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    // composedPath()[0] is the real target even inside shadow DOM.
    const target = event.composedPath()[0];
    if (!isChatInput(target)) return;

    event.stopImmediatePropagation();

    if (event.shiftKey) {
      event.preventDefault();
      dispatchEnter(target, { shiftKey: false });
      return;
    }

    if (isTextArea(target)) {
      // Keep the browser's default action: a textarea inserts a newline itself.
      return;
    }

    // Rich-text editors (e.g. ProseMirror) implement newlines in their own
    // Shift+Enter handler, so delegate to it instead of mutating the DOM.
    event.preventDefault();
    dispatchEnter(target, { shiftKey: true });
  };

  window.addEventListener("keydown", onKeyDown, true);
})();
