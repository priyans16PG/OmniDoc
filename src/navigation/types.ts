/**
 * OmniDoc — src/navigation/types.ts
 *
 * Route names + params for the whole app. Single source of truth for type
 * safe navigation; new screens register here first.
 */
export type RootStackParamList = {
  /** Document list (launch screen). */
  Home: undefined;
  /** Document viewer — always opened with the record to display. */
  Reader: { fileId: string };
};
