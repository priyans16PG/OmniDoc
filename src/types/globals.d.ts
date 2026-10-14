/**
 * Minimal ambient declarations for Node globals that the Jest runtime
 * provides (tests use Buffer to simulate real binary file contents in the
 * FS mock) but which are not part of the React Native type system.
 */
declare const Buffer: {
  from(input: string, encoding?: string): BufferInstance;
  isBuffer(obj: unknown): boolean;
};

interface BufferInstance {
  toString(encoding?: string): string;
  length: number;
}
