/**
 * Type declarations for mammoth's browser bundle (no types shipped for the
 * browser entry point; the node entry's types don't apply to RN).
 */
declare module 'mammoth/mammoth.browser' {
  export interface ConvertResult {
    value: string;
    messages: unknown[];
  }
  export interface ConvertInput {
    arrayBuffer: ArrayBuffer;
  }
  const mammoth: {
    convertToHtml(input: ConvertInput): Promise<ConvertResult>;
  };
  export default mammoth;
}
