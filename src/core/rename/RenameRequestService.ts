/**
 * OmniDoc — src/core/rename/RenameRequestService.ts
 *
 * Bridges "ask the user for a document name" from non-UI code (the OS
 * interception listener in App.tsx, the scan pipeline in HomeScreen) to ONE
 * modal hosted at the app root.
 *
 * Contract:
 *   requestRename(originalName) → Promise<string>  (UI shows the prompt)
 *   completeRename(chosenName)                     (modal button pressed)
 *
 * Requests queue FIFO: a second document arriving while the first prompt is
 * on screen waits its turn. The promise settles with the CHOSEN name — the
 * caller decides what dedup/sync semantics that implies.
 */

interface PendingRequest {
  originalName: string;
  resolve: (chosenName: string) => void;
}

let queue: PendingRequest[] = [];
const listeners = new Set<(current: { originalName: string } | null) => void>();

function emitCurrent(): void {
  const current = queue.length > 0 ? { originalName: queue[0].originalName } : null;
  listeners.forEach(listener => listener(current));
}

/** Shows the rename prompt (queued) and resolves with the user's decision. */
export function requestRename(originalName: string): Promise<string> {
  return new Promise<string>(resolve => {
    queue.push({ originalName, resolve });
    emitCurrent();
  });
}

/** Called by the modal when the user taps Skip or Rename. */
export function completeRename(chosenName: string): void {
  const pending = queue.shift();
  pending?.resolve(chosenName);
  emitCurrent();
}

/**
 * Subscribes the modal host to prompt changes.
 * @returns Unsubscribe function.
 */
export function subscribeRenameRequests(
  listener: (current: { originalName: string } | null) => void,
): () => void {
  listeners.add(listener);
  listener(queue.length > 0 ? { originalName: queue[0].originalName } : null);
  return () => {
    listeners.delete(listener);
  };
}
