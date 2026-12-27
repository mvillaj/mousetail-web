import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Locator } from '@playwright/test';
import { asInstalledApp } from '../installedApp';

const edges = (el: Locator) =>
  el.evaluate((node) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return { left, right, top, bottom };
  });

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

// No model key in the suite, so check the coffee start is offered without spending a suggestion.
test('the new-profile dialog leads with scratch and offers factory and coffee starts', async ({
  page,
}) => {
  await page.goto('/profiles');
  await page.getByRole('button', { name: 'New profile' }).click();

  const dialog = page.getByRole('dialog', { name: 'New brew profile' });
  await expect(dialog.getByRole('heading', { name: 'Design for a coffee' })).toBeVisible();
  await expect(dialog.getByText(/ANTHROPIC_API_KEY/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Choose a coffee' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /Start from scratch/ })).toBeVisible();

  await dialog.getByRole('button', { name: /Use a Fellow profile/ }).click();
  await expect(dialog.getByRole('button', { name: /^Lever/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByRole('button', { name: /Start from scratch/ })).toBeVisible();
});

test('the new-profile dialog keeps keyboard focus until it closes', async ({ page }) => {
  await page.goto('/profiles');
  const opener = page.getByRole('button', { name: 'New profile' });
  await opener.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'New brew profile' });
  await expect(dialog).toBeFocused();
  // Without a model key the coffee start is disabled, so the Fellow start is the last stop.
  const stops = [
    dialog.getByRole('button', { name: 'Close' }),
    dialog.getByRole('button', { name: /Start from scratch/ }),
    dialog.getByRole('button', { name: /Use a Fellow profile/ }),
  ];
  for (const stop of [...stops, stops[0]]) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(stops[2]).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(dialog).toBeHidden();
});

// The model is stubbed, so the flow runs without a key and spends nothing.
test('a suggested profile lists its changes and designs again for another goal', async ({
  page,
}) => {
  const coffee = {
    id: 'cof_e2e_suggest',
    name: 'Suggest e2e',
    roaster: 'E2E Roasters',
    roastLevel: 'light',
    process: 'washed',
    origin: 'Ethiopia',
  };
  const suggestion = (goal: string, rationale: string, changes: string[]) => ({
    profile: {
      id: 'suggested',
      name: `Suggest e2e - ${goal}`,
      description: `For ${goal}.`,
      doseG: 18,
      ratio: 2.5,
      brewTempC: 93.88,
      transition: 'smooth',
      decliningTemp: false,
      stages: [
        {
          id: 's0',
          kind: 'preinfusion',
          label: 'Pre-infusion',
          durationS: 10,
          pressureBar: 3,
          endPressureBar: 3,
          flowLimitMlS: 4.5,
        },
        {
          id: 's1',
          kind: 'infusion',
          label: 'Infusion',
          durationS: 16,
          pressureBar: 9,
          endPressureBar: 9,
          flowLimitMlS: 4.5,
        },
      ],
    },
    rationale,
    coffeeName: coffee.name,
    flavorGoal: goal,
    changes,
  });
  const goalsAsked: unknown[] = [];
  await page.route('**/api/ai/status', (route) => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/coffees', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [coffee] }) : route.continue(),
  );
  await page.route('**/api/ai/suggest-profile/*', (route) => {
    const goal = route.request().postDataJSON()?.goal;
    goalsAsked.push(goal);
    return route.fulfill({
      json:
        goal === 'body'
          ? suggestion('body', 'Shorter ratio for weight.', ['Ratio 1:2.5 → 1:2.0'])
          : suggestion('clarity', 'Lower pressure for a cleaner cup.', ['Infusion 9 → 8.5 bar']),
    });
  });

  await page.goto('/profiles');
  await page.getByRole('button', { name: 'New profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'New brew profile' });
  await dialog.getByRole('button', { name: 'Choose a coffee' }).click();
  await dialog.getByRole('radio', { name: /Suggest e2e/ }).click();
  await dialog.getByRole('button', { name: 'Generate profile' }).click();

  const note = page.getByRole('region', { name: 'For Suggest e2e' });
  await expect(note).toContainText('Lower pressure for a cleaner cup.');
  await expect(note.getByRole('list', { name: 'Changed from the starting rules' })).toHaveText(
    'Infusion 9 → 8.5 bar',
  );
  await expect(note.getByRole('button', { name: 'Clarity' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await note.getByRole('button', { name: 'Body' }).click();
  await expect(note).toContainText('Shorter ratio for weight.');
  await expect(page.getByLabel('Name')).toHaveValue('Suggest e2e - body');
  await expect(note.getByRole('button', { name: 'Body' })).toHaveAttribute('aria-pressed', 'true');
  expect(goalsAsked).toEqual([undefined, 'body']);

  // Saving keeps the page: same field, same place down the page, and only the note goes.
  const name = await page.getByLabel('Name').elementHandle();
  await page.getByRole('button', { name: 'Add step' }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(note).toHaveCount(0);
  expect(await name?.evaluate((el) => el.isConnected)).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

// The Fellow app runs 1:1 to 1:5 in half steps, so 1:5 must save.
test('a profile saves at a 1:5 ratio, and the ratio moves in half steps', async ({ page }) => {
  await page.goto('/profiles/new');
  const ratio = page.getByLabel('Ratio (1:x)');
  await expect(ratio).toHaveAttribute('max', '5');
  await expect(ratio).toHaveAttribute('step', '0.5');

  await page.getByLabel('Name').fill('Long ratio e2e');
  await ratio.fill('5');
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/profiles',
  );
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  const res = await created;
  expect(res.status(), await res.text()).toBeLessThan(300);

  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await page.reload();
  await expect(page.getByLabel('Ratio (1:x)')).toHaveValue('5');
});

test('the dose can be cleared and typed in again', async ({ page }) => {
  await page.goto('/profiles/new');
  const dose = page.getByLabel('Dose (g)');
  await dose.click();
  await dose.press('ControlOrMeta+a');
  await dose.press('Backspace');
  await expect(dose).toHaveValue('');
  await dose.pressSequentially('18.5');
  await expect(dose).toHaveValue('18.5');
  // A blank profile is 1:2.
  await expect(page.getByText('Yield 37 g')).toBeVisible();

  await dose.press('ControlOrMeta+a');
  await dose.press('Backspace');
  await page.getByLabel('Name').click();
  await expect(dose).toHaveValue('18.5');
});

test('a ratio typed past 1:5 comes back to 1:5', async ({ page }) => {
  await page.goto('/profiles/new');
  const ratio = page.getByLabel('Ratio (1:x)');
  await ratio.fill('8');
  await expect(ratio).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Name').click();
  await expect(ratio).toHaveValue('5');
  // Said in a toast, which shows wherever the page is scrolled.
  const toast = page
    .getByRole('region', { name: 'Notifications' })
    .getByRole('listitem')
    .filter({ hasText: 'Ratio set to 1:5' });
  await expect(toast).toContainText('1:8 is past what the ES1 takes.');
  await expect(toast).toBeInViewport();
  // And it is read out, through the live region that was there all along.
  await expect(page.getByRole('status').filter({ hasText: 'Ratio set to 1:5' })).toHaveCount(1);
  // A blank profile doses 18 g.
  await expect(page.getByText('Yield 90 g')).toBeVisible();
});

test('a ratio between the half steps is rounded, and says so', async ({ page }) => {
  await page.goto('/profiles/new');
  const ratio = page.getByLabel('Ratio (1:x)');
  await ratio.fill('2.3');
  await page.getByLabel('Name').click();
  await expect(ratio).toHaveValue('2.5');
  const toast = page.getByRole('region', { name: 'Notifications' }).getByRole('status');
  await expect(toast).toContainText('Ratio set to 1:2.5');
  await expect(toast).toContainText('1:2.3 falls between the steps the ES1 offers.');
});

// The Fellow app runs steps to 120 s and sets transition (default smooth) and declining temperature (default off) per profile.
test('a profile saves a long ramp-down, fast transitions and declining temperature', async ({
  page,
}) => {
  await page.goto('/profiles/new');
  const transitions = page.getByRole('group', { name: 'Transitions' });
  await expect(transitions.getByRole('button', { name: 'Smooth' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByLabel('Name').fill('Long ramp e2e');
  const ramp = page.getByLabel('Ramp-down seconds');
  await expect(ramp).toHaveAttribute('max', '120');
  await ramp.fill('90');
  await transitions.getByRole('button', { name: 'Fast' }).click();
  const declining = page.getByRole('group', { name: 'Declining temperature' });
  await expect(declining.getByRole('button', { name: 'Off' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await declining.getByRole('button', { name: 'On' }).click();

  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/profiles',
  );
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  const res = await created;
  expect(res.status(), await res.text()).toBeLessThan(300);
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  await page.reload();
  await expect(page.getByLabel('Ramp-down seconds')).toHaveValue('90');
  await expect(
    page.getByRole('group', { name: 'Transitions' }).getByRole('button', { name: 'Fast' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('group', { name: 'Declining temperature' }).getByRole('button', { name: 'On' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('phases are removed from their menu, added back, and saved', async ({ page }) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Phases e2e');

  await page.getByRole('button', { name: 'More for pre-infusion' }).click();
  await page.getByRole('menuitem', { name: 'Remove pre-infusion' }).click();
  await expect(page.getByLabel('Pre-infusion seconds')).toHaveCount(0);

  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByLabel('Step 2 seconds').fill('12');
  await page.getByRole('button', { name: 'More for step 2' }).click();
  await page.getByRole('menuitem', { name: 'Move earlier' }).click();
  await expect(page.getByLabel('Step 1 seconds')).toHaveValue('12');

  await page.getByRole('button', { name: 'Add pre-infusion' }).click();
  await expect(page.getByLabel('Pre-infusion seconds')).toBeFocused();

  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/profiles',
  );
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  const res = await created;
  expect(res.status(), await res.text()).toBeLessThan(300);
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);

  await page.reload();
  await expect(page.getByLabel('Pre-infusion seconds')).toBeVisible();
  await expect(page.getByLabel('Step 1 seconds')).toHaveValue('12');
});

test('an edit after saving is marked unsaved, and leaving asks first', async ({ page }) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Unsaved e2e');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  const save = page.getByRole('button', { name: /^(Save|Saved)$/ });
  await expect(save).toBeDisabled();

  await page
    .getByRole('group', { name: 'Transitions' })
    .getByRole('button', { name: 'Fast' })
    .click();
  await expect(page.getByRole('button', { name: 'Saved' })).toHaveCount(0);
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await expect(save).toBeEnabled();

  // Declined: the edit stays on screen.
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('link', { name: '← profiles' }).first().click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  // Accepted: the link goes through.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('link', { name: '← profiles' }).first().click();
  await expect(page).toHaveURL(/\/profiles$/);
});

test('the browser back button asks before leaving unsaved changes', async ({ page }) => {
  await page.goto('/profiles');
  await page.getByRole('button', { name: 'New profile' }).click();
  await page.getByRole('button', { name: /^Start from scratch/ }).click();
  await page.getByLabel('Name').fill('Back button e2e');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Save|Saved)$/ })).toBeDisabled();
  const here = page.url();

  await page.getByLabel('Pre-infusion seconds').fill('7');
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  // Declined: back to the profile, edit and all.
  page.once('dialog', (d) => d.dismiss());
  await page.goBack();
  await expect(page).toHaveURL(here);
  await expect(page.getByLabel('Pre-infusion seconds')).toHaveValue('7');
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  // Accepted: back goes through.
  page.once('dialog', (d) => d.accept());
  await page.goBack();
  await expect(page).toHaveURL(/\/profiles$/);
});

test('on a phone, the wordmark asks before leaving unsaved changes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Phone leave e2e');
  const save = page.getByRole('button', { name: /^(Save|Saved)$/ });
  await save.click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByLabel('Pre-infusion seconds').fill('7');
  await expect(save).toBeEnabled();

  page.once('dialog', (d) => d.dismiss());
  await page.locator('.topbar .brand-link').click();
  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByLabel('Pre-infusion seconds')).toHaveValue('7');
});

const PHONES = [
  { where: 'a narrow phone browser', width: 320, height: 568 },
  {
    where: 'a phone browser on its side',
    width: 812,
    height: 330,
    insets: { left: 47, right: 47 },
  },
  {
    where: 'the installed app',
    width: 390,
    height: 844,
    installed: true,
    insets: { top: 47, bottom: 34 },
  },
  {
    where: 'the installed app on its side',
    width: 844,
    height: 390,
    installed: true,
    insets: { left: 47, right: 47, bottom: 21 },
  },
];

for (const { where, width, height, installed, insets } of PHONES) {
  test(`in ${where}, the editor's bar lines up with the sheet and clears the last field`, async ({
    page,
  }) => {
    if (installed) await asInstalledApp(page);
    await page.setViewportSize({ width, height });
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: insets ?? {} });
    await page.goto('/profiles/new');
    const bar = page.locator('.profile-strip');
    const sheet = page.locator('.profile-sheet');
    await expect(bar.getByText('18→36 g', { exact: true })).toBeVisible();
    await expect(bar.getByText(/^\d+ s · 1:2$/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Log shot' })).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();

    const stuck = await edges(bar);
    const { left, right } = await edges(sheet);
    expect(stuck).toMatchObject({ left, right });
    expect(left).toBeGreaterThan(insets?.left ?? 0);
    expect(right).toBeLessThan(width - (insets?.right ?? 0));
    // One gap below it, not the home indicator's inset and a gap on top.
    expect(height - stuck.bottom).toBe(insets?.bottom === 34 ? 20 : 12);

    // Focus alone brings a low field into view, above the bar.
    const last = page.getByLabel('Ramp-down end bar');
    await last.focus();
    expect((await edges(last)).bottom).toBeLessThanOrEqual(stuck.top);

    // At the end the bar rests under the sheet, without having moved on screen. To the nearest pixel: scrolling rounds.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect((await edges(sheet)).bottom).toBeCloseTo(stuck.top - 12, 0);
    expect((await edges(bar)).bottom).toBeCloseTo(stuck.bottom, 0);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('link', { name: '← profiles' }).click();
    await expect(page).toHaveURL(/\/profiles$/);
    await expect(page.locator('.tabbar')).toHaveCount(installed ? 1 : 0);
    if (installed) await expect(page.getByRole('link', { name: 'Log shot' })).toBeVisible();
  });
}

for (const installed of [false, true]) {
  const what = installed
    ? 'in the installed app, the navigation and the editor bar trade places'
    : 'in a phone browser, the editor bar comes up';
  test(`${what} on a tap, not on back`, async ({ page }) => {
    if (installed) await asInstalledApp(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profiles');
    await page.evaluate(() => {
      const moves: string[] = [];
      Object.assign(window, { moves });
      document.addEventListener('transitionrun', (e) => {
        if (e.propertyName === 'translate' && (e.target as Element).matches('.tabbar'))
          moves.push('navigation');
      });
      document.addEventListener('animationstart', (e) => {
        if ((e.target as Element).matches('.profile-strip')) moves.push('editor bar');
      });
    });
    const takeMoves = () =>
      page.evaluate(() => (window as unknown as { moves: string[] }).moves.splice(0).sort());
    const nav = page.locator('.tabbar');
    const bar = page.locator('.profile-strip');

    await page.getByRole('button', { name: 'New profile' }).click();
    await page.getByRole('button', { name: /Start from scratch/ }).click();
    await expect(nav).toBeHidden();
    // Both rest at the same height.
    await expect.poll(async () => (await edges(bar)).bottom).toBe(844 - 12);
    expect(await takeMoves()).toEqual(installed ? ['editor bar', 'navigation'] : ['editor bar']);

    await page.getByRole('link', { name: '← profiles' }).click();
    await expect(bar).toHaveCount(0);
    if (installed) {
      await expect(nav).toBeVisible();
      await expect.poll(async () => (await edges(nav)).bottom).toBe(844 - 12);
    }
    expect(await takeMoves()).toEqual(installed ? ['navigation'] : []);

    await page.goBack();
    await expect(bar).toBeVisible();
    await expect(nav).toBeHidden();
    expect(await takeMoves()).toEqual([]);
  });
}

test('a second profile with the same name is refused, and the edits stay', async ({ page }) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Twin e2e');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Twin e2e');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(
    page.getByText('You already have a profile named “Twin e2e”.').first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/profiles\/new$/);
  await expect(page.getByLabel('Name')).toHaveValue('Twin e2e');
});

// Fellow's side is stubbed: the profile reads as sent, and the share answer is canned.
test('a profile on the machine can be shared as a brew.link with a QR code', async ({ page }) => {
  const link = 'https://brew.link/p/e2eShare02/espresso';
  const name = `E2E Share ${Date.now().toString(36)}`;
  await page.goto('/profiles');
  // Clerk has a session once the signed-in page is up.
  await expect(page.getByRole('button', { name: 'New profile' })).toBeVisible();

  const call = (path: string, method = 'GET', body?: unknown) =>
    page.evaluate(
      async ({ path, method, body }) => {
        const token = await (
          window as unknown as { Clerk: { session: { getToken: () => Promise<string> } } }
        ).Clerk.session.getToken();
        const res = await fetch(`/api${path}`, {
          method,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return res.status === 204 ? null : res.json();
      },
      { path, method, body },
    );
  const [stock] = (await call('/profiles/stock')) as { name: string }[];
  const created = (await call('/profiles', 'POST', {
    name,
    isPublic: false,
    profile: { ...stock, id: 'new', name, doseG: 22.5, ratio: 5 },
  })) as { id: string };
  expect(created.id, JSON.stringify(created)).toMatch(/^prf_/);

  try {
    await page.route(`**/api/profiles/${created.id}`, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const real = await (await route.fetch()).json();
      await route.fulfill({
        json: {
          ...real,
          origin: 'custom',
          syncState: 'pushed',
          fellowProfileId: 'fp_e2e',
          sourceDeviceId: 'FS_e2e',
        },
      });
    });
    await page.route('**/api/fellow/status', (route) =>
      route.fulfill({
        json: {
          optedIn: true,
          connected: true,
          email: 'e2e@example.com',
          devices: [
            {
              id: 'FS_e2e',
              displayName: 'Kitchen ES1',
              model: 'Espresso Series 1',
              supportsEspressoProfiles: true,
            },
          ],
        },
      }),
    );
    let shared = 0;
    await page.route(`**/api/fellow/share/${created.id}`, (route) => {
      shared += 1;
      return route.fulfill({ json: { shareLink: link } });
    });

    await page.goto(`/profiles/${created.id}`);
    // On small phones the longest figures stop short of the icons.
    const desktop = page.viewportSize();
    for (const width of [320, 360, 375]) {
      await page.setViewportSize({ width, height: 640 });
      await expect(page.getByRole('button', { name: 'Share via Fellow' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Sync with Fellow' })).toBeVisible();
      const figures = await edges(page.locator('.profile-readout'));
      const icons = await edges(page.locator('.profile-actions'));
      expect(figures.right).toBeLessThanOrEqual(icons.left);
    }
    if (desktop) await page.setViewportSize(desktop);
    await page.getByRole('button', { name: 'Share via Fellow' }).click();

    const dialog = page.getByRole('dialog', { name: 'Share via Fellow' });
    await expect(dialog.getByRole('link', { name: 'Open in Fellow app' })).toHaveAttribute(
      'href',
      link,
    );
    await expect(
      dialog.getByRole('img', { name: `QR code for ${name} in the Fellow app` }),
    ).toBeVisible();
    expect(shared).toBe(1);
  } finally {
    await call(`/profiles/${created.id}`, 'DELETE');
  }
});

test('a profile is deleted from its menu on the profiles list, once confirmed', async ({
  page,
}) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Delete me e2e');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  await page.goto('/profiles');
  const sheet = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'Delete me e2e' }),
  });
  await expect(sheet.getByText('Custom profile')).toBeVisible();
  await expect(sheet.getByText('Not sent to Fellow')).toBeVisible();

  await sheet.getByRole('button', { name: 'More for Delete me e2e' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete profile?' });
  await expect(dialog.getByText('Delete me e2e', { exact: true })).toBeVisible();
  // Never sent, so there is nothing on Fellow to offer.
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Delete profile' }).click();
  const notifications = page.getByRole('region', { name: 'Notifications' });
  await expect(notifications.getByRole('status')).toContainText('Deleted “Delete me e2e”');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

// Fellow's side is stubbed, so nothing reaches the real API.
// A profile sent to the machine.
const sent = (id: string, name: string, origin: string) => ({
  id,
  userId: 'usr_e2e',
  name,
  description: null,
  isPublic: false,
  profile: {
    id,
    name,
    doseG: 18,
    ratio: 2,
    brewTempC: 93,
    stages: [
      {
        id: 's1',
        kind: 'infusion',
        durationS: 22,
        pressureBar: 9,
        endPressureBar: 9,
        flowLimitMlS: 4.5,
      },
    ],
  },
  syncState: 'pushed',
  fellowProfileId: `fp_${id}`,
  shareLink: null,
  lastPushedAt: null,
  machineState: null,
  machineCheckedAt: null,
  origin,
  sourceDeviceId: 'FS_e2e',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
});

test('a card says when its copy was changed in Fellow or is no longer on the machine', async ({
  page,
}) => {
  const seen = (id: string, name: string, machineState: string, syncState = 'pushed') => ({
    ...sent(id, name, 'custom'),
    syncState,
    machineState,
    machineCheckedAt: new Date(Date.now() - 30 * 3600_000).toISOString(),
  });
  const list = [
    seen('here', 'Here e2e', 'in_sync'),
    seen('gone', 'Gone e2e', 'gone'),
    seen('changed', 'Changed e2e', 'changed'),
    seen('both', 'Both e2e', 'changed', 'stale'),
  ];
  await page.route('**/api/profiles', (route) => route.fulfill({ json: list }));
  await page.goto('/profiles');

  const card = (name: string) =>
    page.getByRole('article').filter({ has: page.getByRole('heading', { name }) });
  await expect(card('Here e2e')).toContainText(/On machine.*last checked Yesterday/);
  await expect(card('Gone e2e')).toContainText('No longer on machine');
  await expect(card('Changed e2e')).toContainText('Changed in Fellow');
  await expect(card('Both e2e')).toContainText('Changed in both places');
});

test('a sent profile can be deleted from Fellow in the same step', async ({ page }) => {
  let list = [sent('mine', 'Mine e2e', 'custom'), sent('theirs', 'Classic e2e', 'factory')];
  await page.route('**/api/profiles', (route) => route.fulfill({ json: list }));
  await page.route('**/api/fellow/status', (route) =>
    route.fulfill({
      json: {
        optedIn: true,
        connected: true,
        devices: [
          {
            id: 'FS_e2e',
            displayName: 'Kitchen ES1',
            model: 'Espresso Series 1',
            supportsEspressoProfiles: true,
          },
        ],
      },
    }),
  );
  const deleted: string[] = [];
  await page.route('**/api/fellow/profiles/*', async (route) => {
    deleted.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    list = list.filter((p) => p.id !== 'mine');
    await route.fulfill({ status: 204 });
  });

  await page.goto('/profiles');
  await page.getByRole('button', { name: 'More for Classic e2e' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const theirs = page.getByRole('dialog', { name: 'Delete profile?' });
  await expect(theirs.getByText(/Fellow’s original stays on your machine/)).toBeVisible();
  await expect(theirs.getByRole('checkbox')).toHaveCount(0);
  await theirs.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'More for Mine e2e' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const mine = page.getByRole('dialog', { name: 'Delete profile?' });
  await mine.getByRole('checkbox', { name: /Also delete from Fellow/ }).check();
  await mine.getByRole('button', { name: 'Delete profile' }).click();
  await expect(
    page.getByRole('region', { name: 'Notifications' }).getByRole('status'),
  ).toContainText('Removed from Mousetail and Fellow');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More for Mine e2e' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More for Classic e2e' })).toBeVisible();
  expect(deleted).toEqual(['DELETE /api/fellow/profiles/mine']);
});

test('a profile is duplicated from its menu, and the copy opens in the editor', async ({
  page,
}) => {
  await page.goto('/profiles/new');
  await page.getByLabel('Name').fill('Duplicate me e2e');
  await page.getByLabel('Dose (g)').fill('19.5');
  await page.getByRole('button', { name: /^(Save|Saved)$/ }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  await page.goto('/profiles');
  await page.getByRole('button', { name: 'More for Duplicate me e2e' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();

  await expect(page).toHaveURL(/\/profiles\/(?!new)[^/]+$/);
  await expect(page.getByLabel('Name')).toHaveValue('Duplicate me e2e copy');
  await expect(page.getByLabel('Dose (g)')).toHaveValue('19.5');

  await page.goto('/profiles');
  await expect(page.getByRole('heading', { name: 'Duplicate me e2e', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Duplicate me e2e copy', exact: true }),
  ).toBeVisible();
});
