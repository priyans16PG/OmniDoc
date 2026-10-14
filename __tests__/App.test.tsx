/**
 * Shell test: mounts the real App against the in-memory mocks
 * (see /__mocks__). Verifies the Home screen boots, the header renders, and
 * the one-time demo seeding writes exactly one real file into the sandbox.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';
import * as RNFS from '@dr.pogodin/react-native-fs';
import App from '../App';
import { omnidocMmkv } from '../src/core/storage/mmkv';
import { useDocStore } from '../src/store/useDocStore';
import { useSettingsStore } from '../src/store/useSettingsStore';

const mockFs = RNFS as any;

/** The mounted tree is unmounted after each test so boot timers (thumbnail
 * sweep, sync engine) are cancelled instead of updating state post-test. */
let mountedTree: ReactTestRenderer.ReactTestRenderer | null = null;

afterEach(async () => {
  // Let deferred boot work (thumbnail sweep at 1.5s, sync timers) settle
  // INSIDE act before unmounting, otherwise their state updates warn.
  await ReactTestRenderer.act(async () => {
    await new Promise<void>(resolve => {
      setTimeout(() => resolve(), 3_300);
    });
  });
  mountedTree?.unmount();
  mountedTree = null;
});

/** Paths of committed documents inside the (mocked) sandbox `files/` dir. */
const committedFiles = () =>
  Array.from((mockFs.__mockFiles as Map<string, string>).keys()).filter((path: string) =>
    path.includes('/files/'),
  );

/**
 * Drains the async import pipeline. Every macrotask tick also clears the
 * whole pending microtask queue, so a chain of awaited mock-FS promises
 * settles completely — no matter how many `await` hops it contains.
 */
async function flushAsyncWork() {
  for (let i = 0; i < 50; i += 1) {
    await new Promise<void>(resolve => {
      setImmediate(() => resolve());
    });
  }
}

describe('App shell', () => {
  beforeEach(() => {
    mockFs.__clearMockFiles();
    omnidocMmkv.clearAll();
    // MMKV.clearAll() wipes the backing map but NOT already-hydrated
    // Zustand state — reset the singletons so every test starts from a
    // pristine first-launch condition.
    useSettingsStore.setState({
      themePreference: 'system',
      sortOrder: 'recent',
      hasSeededDemoDoc: false,
    });
    useDocStore.setState({ files: [], isBusy: false, lastError: null });
  });

  test('mounts the Home header', async () => {
    await ReactTestRenderer.act(async () => {
      mountedTree = ReactTestRenderer.create(<App />);
    });
    const texts = mountedTree!.root.findAllByType(Text).map(node => node.props.children);
    expect(JSON.stringify(texts)).toContain('OmniDoc');
  });

  test('seeds exactly one real PDF into the sandbox on first launch', async () => {
    await ReactTestRenderer.act(async () => {
      mountedTree = ReactTestRenderer.create(<App />);
    });
    await ReactTestRenderer.act(async () => {
      await flushAsyncWork();
    });
    expect(committedFiles()).toHaveLength(1);
    // …and the committed bytes must be a real PDF.
    const [path] = committedFiles();
    const contents = mockFs.__mockFiles.get(path) as string;
    expect(contents.startsWith('%PDF-1.4')).toBe(true);
    expect(contents.trimEnd().endsWith('%%EOF')).toBe(true);
  });
});
