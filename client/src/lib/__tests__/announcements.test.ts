import { describe, expect, it } from 'vitest';
import { announcementRefSchema } from '@brewlab/shared';
import { ANNOUNCEMENTS, isUnannounced, isUnseen } from '../announcements';

const NEWS = {
  id: '2026-12-27-bag-photo',
  publishedOn: '2026-12-27',
  toast: { title: 'New', description: 'You can now scan a bag.', short: 'Bag scanning.' },
  improvements: [],
};
const JOINED_BEFORE = '2026-10-01T00:00:00.000Z';

describe('isUnseen', () => {
  it('is new to someone who has seen nothing, or only an older one', () => {
    expect(isUnseen(NEWS, { onboardedAt: JOINED_BEFORE, lastSeenAnnouncement: null })).toBe(true);
    expect(
      isUnseen(NEWS, { onboardedAt: JOINED_BEFORE, lastSeenAnnouncement: '2026-11-02-freezer' }),
    ).toBe(true);
  });

  it('is not once opened, nor on an old build after a newer one was', () => {
    for (const lastSeenAnnouncement of [NEWS.id, '2027-01-15-something-later']) {
      expect(isUnseen(NEWS, { onboardedAt: JOINED_BEFORE, lastSeenAnnouncement })).toBe(false);
    }
  });

  it('is not new to someone who joined that day or later, or is still getting started', () => {
    for (const onboardedAt of ['2026-12-27T00:00:00.000Z', '2027-02-01T09:00:00.000Z', null]) {
      expect(isUnseen(NEWS, { onboardedAt, lastSeenAnnouncement: null })).toBe(false);
    }
  });
});

describe('isUnannounced', () => {
  const returning = {
    onboardedAt: JOINED_BEFORE,
    lastSeenAnnouncement: null,
    lastPresentedAnnouncement: null,
  };

  it('is until a toast has told them, which leaves it unseen', () => {
    expect(isUnannounced(NEWS, returning)).toBe(true);
    const told = { ...returning, lastPresentedAnnouncement: NEWS.id };
    expect(isUnannounced(NEWS, told)).toBe(false);
    expect(isUnseen(NEWS, told)).toBe(true);
  });

  it('is again for a newer one, but not for what they have opened or joined after', () => {
    expect(
      isUnannounced(NEWS, { ...returning, lastPresentedAnnouncement: '2026-11-02-freezer' }),
    ).toBe(true);
    expect(isUnannounced(NEWS, { ...returning, lastSeenAnnouncement: NEWS.id })).toBe(false);
    expect(isUnannounced(NEWS, { ...returning, onboardedAt: '2027-01-01T00:00:00.000Z' })).toBe(
      false,
    );
  });
});

describe('the published announcements', () => {
  // The server refuses any other id, and orders by it.
  it('have ids the server accepts, dated the day they were published', () => {
    for (const { id, publishedOn } of ANNOUNCEMENTS) {
      expect(announcementRefSchema.safeParse({ id }).success).toBe(true);
      expect(id.startsWith(`${publishedOn}-`)).toBe(true);
    }
  });

  // Until its day came, every new account would count as having joined before it.
  it('are not dated ahead', () => {
    // A day's grace: today may already be tomorrow where it was written.
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    for (const { publishedOn } of ANNOUNCEMENTS) expect(publishedOn <= tomorrow).toBe(true);
  });

  it('are listed newest first, each id once', () => {
    const ids = ANNOUNCEMENTS.map((a) => a.id);
    expect(ids).toEqual([...new Set(ids)].sort().reverse());
  });
});
