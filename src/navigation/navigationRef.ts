/**
 * OmniDoc — src/navigation/navigationRef.ts
 *
 * Module-level navigation ref so NON-React code can navigate. The OS
 * interception service lives outside the component tree — when a document
 * arrives it must be able to push the Reader screen from a plain callback
 * (see App.tsx), which the ref pattern makes possible.
 */
import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from './types';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();
