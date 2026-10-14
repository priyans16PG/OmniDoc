/**
 * RenameRequestService tests — FIFO queue + promise resolution semantics
 * (two documents arriving while the prompt is open must settle in order).
 */
import {
  completeRename,
  requestRename,
  subscribeRenameRequests,
} from '../src/core/rename/RenameRequestService';

describe('RenameRequestService', () => {
  test('resolves with the chosen name', async () => {
    const pending = requestRename('Scan 1.pdf');
    completeRename('My Scan.pdf');
    await expect(pending).resolves.toBe('My Scan.pdf');
  });

  test('queues concurrent requests and resolves FIFO', async () => {
    const first = requestRename('A.pdf');
    const second = requestRename('B.pdf');

    let current: { originalName: string } | null = null;
    const unsubscribe = subscribeRenameRequests(req => {
      current = req;
    });

    // The FIRST queued request is on screen; the second waits.
    expect(current).toEqual({ originalName: 'A.pdf' });

    completeRename('Renamed A.pdf');
    await expect(first).resolves.toBe('Renamed A.pdf');

    // After the first settles, the second becomes current.
    expect(current).toEqual({ originalName: 'B.pdf' });

    completeRename('B.pdf');
    await expect(second).resolves.toBe('B.pdf');

    // Queue drained → null until the next request.
    expect(current).toBeNull();
    unsubscribe();
  });

  test('skip decision resolves with the original name', async () => {
    const pending = requestRename('Original.pdf');
    completeRename('Original.pdf');
    await expect(pending).resolves.toBe('Original.pdf');
  });
});
