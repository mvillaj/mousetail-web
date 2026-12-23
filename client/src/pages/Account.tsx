import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useClerk, useUser } from '@clerk/clerk-react';
import {
  ANONYMOUS_BREWER,
  publicName,
  usernameProblem,
  type PublicUser,
  type TempUnit,
} from '@brewlab/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useClerkAppearance } from '../hooks/useClerkAppearance';
import { Banner, Field, SaveButton, Segmented } from '../components/ui';
import Checkbox from '../components/Checkbox';
import { FinishPicker, ThemeToggle } from '../components/Appearance';

const memberSince = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

// Clerk owns everything here: the name goes through our server, the rest through Clerk's dialog.
export default function Account() {
  const { user, setUser, logout } = useAuth();
  const { user: clerkUser } = useUser();
  const clerk = useClerk();
  const appearance = useClerkAppearance();

  const [firstName, setFirstName] = useState(clerkUser?.firstName ?? '');
  const [lastName, setLastName] = useState(clerkUser?.lastName ?? '');

  // Clerk's dialog doesn't tell our server, so pull across a newer profile or unknown email.
  const stamp = clerkUser?.updatedAt?.getTime();
  const clerkEmail = clerkUser?.primaryEmailAddress?.emailAddress;
  const seen = useRef<number | undefined>(stamp);
  const checkedEmail = useRef(false);
  useEffect(() => {
    const emailStale =
      !checkedEmail.current && clerkEmail !== undefined && clerkEmail !== user?.email;
    checkedEmail.current = true;
    if (!emailStale && stamp === seen.current) return;
    seen.current = stamp;
    api<PublicUser>('/auth/me/sync', { method: 'POST' })
      .then(setUser)
      .catch(() => {
        // Best effort: the next visit tries again, and nothing here depends on it.
      });
    // `user` omitted: syncing replaces it, and a kept old email must not loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, clerkEmail, setUser]);

  const manageSignIn = () => clerk.openUserProfile({ appearance });

  const dirty =
    firstName.trim() !== (clerkUser?.firstName ?? '') ||
    lastName.trim() !== (clerkUser?.lastName ?? '');

  async function save() {
    const next = await api<PublicUser>('/auth/me', {
      method: 'PATCH',
      body: { firstName: firstName.trim(), lastName: lastName.trim() },
    });
    setUser(next);
    // Remember the new stamp so the sync above doesn't fire for our own change.
    const fresh = await clerkUser?.reload();
    seen.current = fresh?.updatedAt?.getTime() ?? seen.current;
    setFirstName(fresh?.firstName ?? firstName.trim());
    setLastName(fresh?.lastName ?? lastName.trim());
  }

  return (
    <div className="account-page">
      <div className="page-head">
        <h1>My account</h1>
        <p>
          Your Mousetail profile, sign-in, units and appearance. This is separate from any Fellow
          account you connect.
        </p>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Profile</h2>
          {user ? (
            <span className="small faint">Member since {memberSince(user.createdAt)}</span>
          ) : null}
        </div>
        <form className="stack account-form">
          <div className="grid grid-2">
            <Field label="First name">
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                autoComplete="given-name"
                maxLength={256}
              />
            </Field>
            <Field label="Last name">
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoComplete="family-name"
                maxLength={256}
              />
            </Field>
          </div>
          {/* Not an input: Clerk must verify a new address, so it happens in its dialog. */}
          <Field label="Email">
            <div className="account-email">
              <span>{clerkEmail ?? user?.email}</span>
              <button className="btn btn-ghost btn-sm" type="button" onClick={manageSignIn}>
                Change
              </button>
            </div>
          </Field>
          <div>
            <SaveButton label="Save changes" onSave={save} disabled={!dirty} />
          </div>
        </form>
      </section>

      {user ? <PublicIdentityCard user={user} onSaved={setUser} /> : null}

      <section className="card">
        <div className="card-head">
          <h2>Sign-in and security</h2>
        </div>
        <div className="account-rows">
          <div className="account-row">
            <p className="small dim">
              Email addresses, password, connected Google or Apple accounts, and the devices you are
              signed in on.
            </p>
            <button className="btn btn-sm" type="button" onClick={manageSignIn}>
              Manage sign-in
            </button>
          </div>
          <div className="account-row">
            <p className="small dim">Sign out of Mousetail on this device.</p>
            <button className="btn btn-ghost btn-sm" type="button" onClick={logout}>
              Sign out
            </button>
          </div>
          <div className="account-row">
            <p className="small dim">How Mousetail handles your data, and the terms of using it.</p>
            <div className="account-row-links">
              <Link className="btn btn-ghost btn-sm" to="/privacy">
                Privacy
              </Link>
              <Link className="btn btn-ghost btn-sm" to="/terms">
                Terms
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Appearance</h2>
        </div>
        <div className="grid grid-2">
          <div className="stack-sm">
            <h3 className="small dim">Theme</h3>
            <ThemeToggle />
          </div>
          <div className="stack-sm">
            <h3 className="small dim">Colour</h3>
            <FinishPicker />
          </div>
        </div>
      </section>

      {user ? <UnitsCard user={user} onSaved={setUser} /> : null}

      <DeleteAccountCard onDeleted={logout} />
    </div>
  );
}

const TEMP_UNIT_OPTIONS = [
  { value: 'F', label: '°F' },
  { value: 'C', label: '°C' },
] as const;

function UnitsCard({ user, onSaved }: { user: PublicUser; onSaved: (user: PublicUser) => void }) {
  // Shown while it saves, so the switch answers the tap at once.
  const [saving, setSaving] = useState<TempUnit | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(tempUnit: TempUnit) {
    if (saving || tempUnit === user.tempUnit) return;
    setSaving(tempUnit);
    setError(null);
    try {
      onSaved(await api<PublicUser>('/auth/me/temp-unit', { method: 'PATCH', body: { tempUnit } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Units</h2>
      </div>
      <div className="stack-sm">
        <h3 className="small dim">Temperature</h3>
        {/* The wrapper keeps the switch as wide as its options; the stack would stretch it. */}
        <div>
          <Segmented
            label="Temperature unit"
            options={TEMP_UNIT_OPTIONS}
            value={saving ?? user.tempUnit}
            onChange={choose}
          />
        </div>
        <p className="small dim">
          Used everywhere in Mousetail. The Fellow app keeps its own setting.
        </p>
        {error ? <Banner kind="bad">{error}</Banner> : null}
      </div>
    </section>
  );
}

const CONFIRM_WORD = 'delete';

function DeleteAccountCard({ onDeleted }: { onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/me', { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Delete account</h2>
      </div>
      <form onSubmit={remove} className="stack account-form">
        <p className="small dim">
          Deletes your shots, coffees, grinders, machines, profiles, photos and Fellow connection,
          including anything you shared on Explore, and your sign-in. This cannot be undone. Our
          backups keep a copy for up to two days before it expires.
        </p>
        <Field label={`Type “${CONFIRM_WORD}” to confirm`}>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </Field>
        {error ? <Banner kind="bad">{error}</Banner> : null}
        <div>
          <button
            className="btn btn-danger"
            type="submit"
            disabled={busy || typed.trim().toLowerCase() !== CONFIRM_WORD}
          >
            {busy ? 'Deleting…' : 'Delete my account'}
          </button>
        </div>
      </form>
    </section>
  );
}

// Local to Mousetail, unlike the profile above: Clerk never sees these.
function PublicIdentityCard({
  user,
  onSaved,
}: {
  user: PublicUser;
  onSaved: (user: PublicUser) => void;
}) {
  const [username, setUsername] = useState(user.username ?? '');
  const [showRealName, setShowRealName] = useState(user.showRealName);

  // Clearing the name in the card above turns the opt-in off on the server. A name added back
  // MUST NOT bring a stale tick with it, so a changed name resets the box to the server's value.
  const [nameSeen, setNameSeen] = useState(user.realName);
  if (user.realName !== nameSeen) {
    setNameSeen(user.realName);
    setShowRealName(user.showRealName);
  }

  const trimmed = username.trim();
  const problem = trimmed === '' ? null : usernameProblem(trimmed);
  const valid = problem === null;
  const dirty = trimmed !== (user.username ?? '') || showRealName !== user.showRealName;
  const fallback = user.realName ? 'your initials' : `“${ANONYMOUS_BREWER}”`;
  const shownAs = publicName({
    realName: user.realName,
    username: valid ? trimmed || null : user.username,
    showRealName,
  });

  async function save() {
    const next = await api<PublicUser>('/auth/me/public-identity', {
      method: 'PATCH',
      body: { username: trimmed || null, showRealName },
    });
    onSaved(next);
    setUsername(next.username ?? '');
    setShowRealName(next.showRealName);
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Public identity</h2>
      </div>
      <form className="stack account-form">
        <p className="small dim">
          How you appear on coffees and profiles you share. Without a username, others see{' '}
          {fallback}.
        </p>
        <Field
          label="Username"
          hint={
            problem ??
            `3 to 30 letters, numbers, underscores or periods. Leave empty to show ${fallback}.`
          }
        >
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            maxLength={30}
            aria-invalid={!valid}
          />
        </Field>
        {/* Without a first or last name there is nothing to opt in to, and the server refuses it. */}
        {user.realName ? (
          <label className="checkbox">
            <Checkbox checked={showRealName} onCheckedChange={setShowRealName} />
            Show my profile name, {user.realName}, instead
          </label>
        ) : null}
        <p className="small">
          Others see you as <strong>{shownAs}</strong>
        </p>
        <div>
          <SaveButton label="Save public identity" onSave={save} disabled={!dirty || !valid} />
        </div>
      </form>
    </section>
  );
}
