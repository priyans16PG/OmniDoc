/**
 * Jest manual mock for `react-native-mmkv` (a node_modules mock — Jest picks
 * this up automatically, no jest.mock() call needed anywhere).
 *
 * Backs every `createMMKV({ id })` call with an in-memory Map keyed by the
 * instance id, implementing exactly the v4 API surface OmniDoc uses:
 * set / getString / remove / contains / getAllKeys / clearAll.
 * That means the real store + persist middleware logic runs in tests.
 */

function createBackend() {
  const map = new Map();
  return {
    set: (key, value) => {
      map.set(key, value);
    },
    getString: key => {
      const value = map.get(key);
      return typeof value === 'string' ? value : undefined;
    },
    remove: key => {
      map.delete(key);
    },
    contains: key => map.has(key),
    getAllKeys: () => Array.from(map.keys()),
    clearAll: () => map.clear(),
  };
}

const instances = new Map();

module.exports = {
  createMMKV: jest.fn(configuration => {
    const id = (configuration && configuration.id) || 'mmkv.default';
    if (!instances.has(id)) {
      instances.set(id, createBackend());
    }
    return instances.get(id);
  }),

  /** Test helper: wipe every instance between test files. */
  __resetAllMMKVInstances: () => instances.clear(),
};
