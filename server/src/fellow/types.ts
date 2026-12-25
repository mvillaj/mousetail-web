import type { PreservedWireFields } from './live';
import type { Es1Profile, FellowDevice } from '@brewlab/shared';
import type { FellowSession } from 'fellow-es1';

export interface PushResult {
  ok: boolean;
  fellowProfileId?: string;
  // The profile as Fellow saved it. Never set on a failure: a refusal's body can carry tokens.
  raw?: unknown;
  message: string;
  // Fellow refused the session token (401): the user has to sign in again.
  sessionExpired?: boolean;
}

// Fellow's private API can change without notice, which is why the integration is opt-in per user.
export interface FellowClient {
  login(email: string, password: string): Promise<FellowSession>;
  // A new access token (and the refresh token to use next) from the session's refresh token.
  refresh(session: FellowSession): Promise<FellowSession>;
  // Revokes this session at Fellow. The user's Fellow app is a session of its own and stays signed in.
  signOut(session: FellowSession): Promise<void>;
  listDevices(session: FellowSession): Promise<FellowDevice[]>;
  listProfiles(session: FellowSession, deviceId: string): Promise<unknown[]>;
  // Creates a new profile. Always lands in the custom folder.
  pushProfile(
    session: FellowSession,
    deviceId: string,
    profile: Es1Profile,
    preserved?: PreservedWireFields | null,
  ): Promise<PushResult>;
  // Callers MUST first establish the target is ours to write (`profileOrigin`).
  updateProfile(
    session: FellowSession,
    deviceId: string,
    fellowProfileId: string,
    profile: Es1Profile,
    preserved?: PreservedWireFields | null,
  ): Promise<PushResult>;
  // A new brew.link for the machine's copy on every call.
  shareProfile(session: FellowSession, deviceId: string, fellowProfileId: string): Promise<string>;
  deleteProfile(session: FellowSession, deviceId: string, fellowProfileId: string): Promise<void>;
  // Selects a profile on the machine. Any origin: nothing about the profile is written.
  setActiveProfile(
    session: FellowSession,
    deviceId: string,
    fellowProfileId: string,
  ): Promise<void>;
}
