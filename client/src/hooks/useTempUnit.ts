import { DEFAULT_TEMP_UNIT, type TempUnit } from '@brewlab/shared';
import { useAuth } from '../lib/auth';

// The unit this person reads temperatures in. Signed out, there is no account to ask.
export function useTempUnit(): TempUnit {
  return useAuth().user?.tempUnit ?? DEFAULT_TEMP_UNIT;
}
