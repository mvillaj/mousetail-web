import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion, domMax } from 'motion/react';
import { describe, expect, it } from 'vitest';
import { Tabs, type Tab } from '../Tabs';

type Fruit = 'apple' | 'pear' | 'plum';
const TABS: Tab<Fruit>[] = [
  { value: 'apple', label: 'Apples', count: 2, content: <p>Crisp</p> },
  { value: 'pear', label: 'Pears', count: 0, content: <p>Soft</p> },
  { value: 'plum', label: 'Plums', content: <p>Tart</p> },
];

const renderTabs = (defaultValue?: Fruit) =>
  render(
    <LazyMotion features={domMax}>
      <Tabs label="Fruit" tabs={TABS} defaultValue={defaultValue} />
    </LazyMotion>,
  );

describe('Tabs', () => {
  it('names the row and shows the first tab’s panel, labelled by its tab', () => {
    renderTabs();
    expect(screen.getByRole('tablist', { name: 'Fruit' })).toBeInTheDocument();
    const apples = screen.getByRole('tab', { name: 'Apples (2)' });
    expect(apples).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Apples (2)' })).toHaveTextContent('Crisp');
    expect(screen.getByRole('tab', { name: 'Pears (0)' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
  });

  it('points only the chosen tab at its panel, the one panel on the page', () => {
    renderTabs();
    const [apples, pears, plums] = screen.getAllByRole('tab');
    const panel = screen.getByRole('tabpanel');
    expect(apples).toHaveAttribute('aria-controls', panel.id);
    expect(pears).not.toHaveAttribute('aria-controls');
    expect(plums).not.toHaveAttribute('aria-controls');
  });

  it('opens on the default tab when given one', () => {
    renderTabs('plum');
    expect(screen.getByRole('tab', { name: 'Plums' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Tart');
  });

  it('swaps the panel at once when another tab is clicked, fading in only the new one', async () => {
    renderTabs();
    expect(screen.getByRole('tabpanel')).not.toHaveAttribute('data-arriving');
    await userEvent.click(screen.getByRole('tab', { name: 'Pears (0)' }));
    expect(screen.getByRole('tab', { name: 'Pears (0)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Soft');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('data-arriving');
    expect(screen.queryByText('Crisp')).not.toBeInTheDocument();
  });

  it('keeps one tab in the tab order, and moves along the row with the arrow keys', async () => {
    renderTabs();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);

    await userEvent.tab();
    expect(tabs[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(tabs[2]).toHaveFocus();
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(tabs[0]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(tabs[2]).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Crisp');
  });
});
