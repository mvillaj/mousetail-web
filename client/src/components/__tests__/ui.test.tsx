import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LazyMotion, MotionGlobalConfig, domMax } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOADING_DELAY_MS } from '../../hooks/useDelayPassed';
import {
  Confidence,
  DecimalInput,
  Field,
  Modal,
  fitNumber,
  ModalHeaderSlot,
  NumberInput,
  RatingInput,
  Skeleton,
  RatingScore,
  Stars,
  Working,
} from '../ui';

describe('Field', () => {
  it('ties the label to its input', () => {
    render(
      <Field label="Coffee name" hint="As printed on the bag.">
        <input />
      </Field>,
    );
    const input = screen.getByLabelText('Coffee name');
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAccessibleDescription('As printed on the bag.');
  });

  it('keeps an id the input already has', () => {
    render(
      <Field label="Roaster">
        <input id="roaster" />
      </Field>,
    );
    expect(screen.getByLabelText('Roaster')).toHaveAttribute('id', 'roaster');
  });

  it('names a composite child as a group', () => {
    render(
      <Field label="Rating">
        <div>
          <button type="button">1 star</button>
        </div>
      </Field>,
    );
    expect(screen.getByRole('group', { name: 'Rating' })).toBeInTheDocument();
  });
});

describe('RatingScore', () => {
  it('gives the whole rating to screen readers, and shows only the number', () => {
    render(<RatingScore value={4} />);
    const score = screen.getByRole('img', { name: '4 of 5 stars' });
    expect(score).toHaveTextContent(/^4$/);
  });

  it('shows a dash for a shot nobody rated, and says so', () => {
    render(<RatingScore value={null} />);
    expect(screen.getByRole('img', { name: 'Unrated' })).toHaveTextContent('—');
  });
});

describe('Stars', () => {
  it('labels the rating for screen readers', () => {
    render(<Stars value={4} />);
    expect(screen.getByRole('img', { name: '4 of 5 stars' })).toBeInTheDocument();
  });

  it('says unrated when there is no value', () => {
    render(<Stars value={null} />);
    expect(screen.getByText('unrated')).toBeInTheDocument();
  });
});

describe('RatingInput', () => {
  it('reports the clicked star', async () => {
    const onChange = vi.fn();
    render(<RatingInput value={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: '3 stars' }));
    expect(onChange).toHaveBeenCalledWith(3);
  });

  it('clears the rating when the current star is clicked again', async () => {
    const onChange = vi.fn();
    render(<RatingInput value={3} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: '3 stars' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('marks stars up to the value as pressed', () => {
    render(<RatingInput value={2} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: '2 stars' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '3 stars' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  describe('the burst', () => {
    function Rating({ start = null }: { start?: number | null }) {
      const [value, setValue] = useState<number | null>(start);
      return <RatingInput value={value} onChange={setValue} />;
    }
    const sparksOn = (n: number) =>
      screen.getByRole('button', { name: `${n} stars` }).querySelectorAll('.rating-spark');
    const popping = (container: HTMLElement) =>
      [...container.querySelectorAll('[data-pop]')].map((star) =>
        star.closest('button')!.getAttribute('aria-label'),
      );

    // As in the app once motion's engine is in (lib/motion.ts).
    beforeEach(() => {
      document.documentElement.dataset.motion = 'ready';
    });
    afterEach(() => {
      delete document.documentElement.dataset.motion;
    });

    it('throws sparks from the star that raised the rating', async () => {
      const { container } = render(<Rating />);
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(0);
      await userEvent.click(screen.getByRole('button', { name: '4 stars' }));
      expect(sparksOn(4).length).toBeGreaterThan(0);
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(sparksOn(4).length);
    });

    it('starts the sparks visible on a page that skips its own entrance', async () => {
      render(
        <AnimatePresence initial={false}>
          <Rating key="form" />
        </AnimatePresence>,
      );
      await userEvent.click(screen.getByRole('button', { name: '4 stars' }));
      expect(sparksOn(4)[0]).toHaveStyle({ opacity: '1' });
    });

    it('stays quiet when the rating goes down or is cleared', async () => {
      const { container } = render(<Rating start={4} />);
      await userEvent.click(screen.getByRole('button', { name: '2 stars' }));
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(0);
      await userEvent.click(screen.getByRole('button', { name: '2 stars' }));
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(0);
    });

    it('does not celebrate a rating that was already there', () => {
      const { container } = render(<Rating start={5} />);
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(0);
      expect(popping(container)).toEqual([]);
    });

    it('pops only the stars the click lit', async () => {
      const { container } = render(<Rating start={2} />);
      await userEvent.click(screen.getByRole('button', { name: '4 stars' }));
      expect(popping(container)).toEqual(['3 stars', '4 stars']);
      await userEvent.click(screen.getByRole('button', { name: '1 stars' }));
      expect(popping(container)).toEqual([]);
    });

    it('stays still when the rating changes without a click', async () => {
      const { container, rerender } = render(<RatingInput value={1} onChange={() => {}} />);
      await userEvent.click(screen.getByRole('button', { name: '2 stars' }));
      rerender(<RatingInput value={5} onChange={() => {}} />);
      expect(popping(container)).toEqual([]);
    });

    it('throws no sparks before motion’s engine is in, even once it arrives', async () => {
      delete document.documentElement.dataset.motion;
      const { container, rerender } = render(<Rating />);
      await userEvent.click(screen.getByRole('button', { name: '3 stars' }));
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(0);
      document.documentElement.dataset.motion = 'ready';
      rerender(<Rating />);
      expect(container.querySelectorAll('.rating-spark')).toHaveLength(0);
    });
  });
});

describe('Modal', () => {
  it('closes on Escape and on the close button', async () => {
    const onClose = vi.fn();
    render(
      <Modal title="Edit shot" onClose={onClose}>
        body
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Edit shot' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not close when clicking inside the dialog', async () => {
    const onClose = vi.fn();
    render(
      <Modal title="Edit shot" onClose={onClose}>
        body
      </Modal>,
    );
    await userEvent.click(screen.getByText('body'));
    expect(onClose).not.toHaveBeenCalled();
  });
  it('closes when the margin around it is pressed', async () => {
    // The scroll layer sits over the scrim, so a press beside the dialog lands on it.
    const onClose = vi.fn();
    const { container } = render(
      <Modal title="Edit shot" onClose={onClose}>
        body
      </Modal>,
    );
    await userEvent.click(container.querySelector('.overlay-scroll')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('stays open when its scrollbar is pressed', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal title="Edit shot" onClose={onClose}>
        body
      </Modal>,
    );
    // A 400px-wide scroller whose last 15px are its scrollbar.
    const scroller = container.querySelector('.overlay-scroll') as HTMLElement;
    Object.defineProperty(scroller, 'offsetWidth', { value: 400 });
    Object.defineProperty(scroller, 'clientWidth', { value: 385 });
    fireEvent.mouseDown(scroller, { clientX: 390 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(scroller, { clientX: 20 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open when something rendered through a portal from inside it is pressed', async () => {
    const onClose = vi.fn();
    render(
      <Modal title="Edit shot" onClose={onClose}>
        {createPortal(<button>Picker option</button>, document.body)}
      </Modal>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Picker option' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is readable even when the motion engine never arrives', () => {
    render(
      <LazyMotion features={() => new Promise<never>(() => {})} strict>
        <Modal title="Edit shot" onClose={() => {}}>
          body
        </Modal>
      </LazyMotion>,
    );
    expect(screen.getByRole('dialog', { name: 'Edit shot' })).not.toHaveStyle({ opacity: '0' });
  });

  it('leaves the page once closed inside AnimatePresence', async () => {
    MotionGlobalConfig.skipAnimations = true;
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <LazyMotion features={domMax}>
          <AnimatePresence>
            {open ? (
              <Modal key="m" title="Edit shot" onClose={() => setOpen(false)}>
                body
              </Modal>
            ) : null}
          </AnimatePresence>
        </LazyMotion>
      );
    }
    try {
      render(<Host />);
      await userEvent.click(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    } finally {
      MotionGlobalConfig.skipAnimations = false;
    }
  });
});

describe('Modal focus', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
  });
  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
  });

  function Page({ children }: { children?: ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
      <LazyMotion features={domMax}>
        <button onClick={() => setOpen(true)}>Open</button>
        <button>Behind</button>
        <AnimatePresence>
          {open ? (
            <Modal key="m" title="Edit shot" onClose={() => setOpen(false)}>
              {children}
            </Modal>
          ) : null}
        </AnimatePresence>
      </LazyMotion>
    );
  }
  const openModal = () => userEvent.click(screen.getByRole('button', { name: 'Open' }));
  const button = (name: string) => screen.getByRole('button', { name });

  it('moves into the dialog when it opens', async () => {
    render(<Page />);
    await openModal();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('leaves focus on a field that asked for it, and still gives it back to the opener', async () => {
    render(
      <Page>
        <input aria-label="Title" autoFocus />
      </Page>,
      { wrapper: StrictMode },
    );
    await openModal();
    expect(screen.getByLabelText('Title')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(button('Open')).toHaveFocus();
  });

  it('wraps Tab at both ends, past controls that cannot take focus', async () => {
    render(
      <Page>
        <button>Save</button>
        <button disabled>Not yet</button>
        <button tabIndex={-1}>Skipped</button>
      </Page>,
    );
    await openModal();
    await userEvent.tab({ shift: true });
    expect(button('Save')).toHaveFocus();
    await userEvent.tab();
    expect(button('Close')).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(button('Save')).toHaveFocus();
  });

  it('brings Tab back in after the focused control is removed', async () => {
    function Step() {
      const [sent, setSent] = useState(false);
      return sent ? <p>Sent</p> : <button onClick={() => setSent(true)}>Send</button>;
    }
    render(
      <Page>
        <Step />
      </Page>,
    );
    await openModal();
    await userEvent.click(button('Send'));
    expect(document.body).toHaveFocus();
    await userEvent.tab();
    expect(button('Close')).toHaveFocus();
  });

  it('brings focus back when the browser tabs past the stops that are left', async () => {
    render(
      <Page>
        <input aria-label="Name" />
        <button>Save</button>
      </Page>,
    );
    await openModal();
    // Safari's Tab skips buttons by default, so from the last field it lands behind the dialog.
    const name = screen.getByLabelText('Name');
    act(() => name.focus());
    fireEvent.keyDown(name, { key: 'Tab' });
    act(() => button('Behind').focus());
    expect(button('Close')).toHaveFocus();
  });

  it('wraps from a control that was disabled while it had focus', async () => {
    function Save() {
      const [busy, setBusy] = useState(false);
      return (
        <button disabled={busy} onClick={() => setBusy(true)}>
          Save
        </button>
      );
    }
    render(
      <Page>
        <Save />
      </Page>,
    );
    await openModal();
    await userEvent.click(button('Save'));
    expect(button('Save')).toBeDisabled();
    // Prevented, so the browser never moves focus itself.
    expect(fireEvent.keyDown(document.body, { key: 'Tab' })).toBe(false);
    expect(button('Close')).toHaveFocus();
  });

  it('counts a radio group as one stop, at its checked radio', async () => {
    render(
      <Page>
        <input type="radio" name="bag" aria-label="This bag" defaultChecked />
        <input type="radio" name="bag" aria-label="A new bag" />
      </Page>,
    );
    await openModal();
    act(() => screen.getByLabelText('This bag').focus());
    await userEvent.tab();
    expect(button('Close')).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByLabelText('This bag')).toHaveFocus();
  });

  it('returns to the latest opener when reopened before its exit ends', async () => {
    MotionGlobalConfig.skipAnimations = false;
    function TwoOpeners() {
      const [open, setOpen] = useState(false);
      return (
        <LazyMotion features={domMax}>
          <button onClick={() => setOpen(true)}>First</button>
          <button onClick={() => setOpen(true)}>Second</button>
          <AnimatePresence>
            {open ? (
              <Modal key="m" title="The pour" onClose={() => setOpen(false)}>
                body
              </Modal>
            ) : null}
          </AnimatePresence>
        </LazyMotion>
      );
    }
    render(<TwoOpeners />);
    await userEvent.click(button('First'));
    const dialog = screen.getByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(button('First')).toHaveFocus();
    await userEvent.click(button('Second'));
    // The same dialog, caught on its way out.
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(button('Second')).toHaveFocus();
  });

  it('holds Tab when nothing inside can take focus', async () => {
    render(
      <>
        <button>Behind</button>
        <Modal title="Sending" dismissible={false} onClose={() => {}}>
          Sending
        </Modal>
      </>,
    );
    await userEvent.tab();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('returns to the opener on close, and Tab is free again', async () => {
    render(<Page />);
    await openModal();
    await userEvent.click(button('Close'));
    expect(button('Open')).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.tab();
    expect(button('Behind')).toHaveFocus();
  });

  it('returns to the opener when it unmounts without an exit', async () => {
    function Bare() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          {open ? <Modal title="Edit shot" onClose={() => setOpen(false)} children="body" /> : null}
        </>
      );
    }
    render(<Bare />);
    await openModal();
    await userEvent.keyboard('{Escape}');
    expect(button('Open')).toHaveFocus();
  });

  it('leaves focus where closing it sent it', async () => {
    function Moves() {
      const [open, setOpen] = useState(true);
      return (
        <LazyMotion features={domMax}>
          <input aria-label="Next" />
          <AnimatePresence>
            {open ? (
              <Modal
                key="m"
                title="Edit shot"
                onClose={() => {
                  setOpen(false);
                  screen.getByLabelText('Next').focus();
                }}
              >
                body
              </Modal>
            ) : null}
          </AnimatePresence>
        </LazyMotion>
      );
    }
    render(<Moves />);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByLabelText('Next')).toHaveFocus();
  });
});

describe('ModalHeaderSlot', () => {
  it('puts its content in the modal header, beside the close button', () => {
    render(
      <Modal title="Log" onClose={() => {}}>
        <ModalHeaderSlot>
          <button>Mode</button>
        </ModalHeaderSlot>
        <p>body</p>
      </Modal>,
    );
    const header = screen.getByRole('heading', { name: 'Log' }).parentElement!;
    expect(header).toContainElement(screen.getByRole('button', { name: 'Mode' }));
    expect(header).not.toContainElement(screen.getByText('body'));
  });

  it('renders in place when there is no modal', () => {
    render(
      <ModalHeaderSlot>
        <button>Mode</button>
      </ModalHeaderSlot>,
    );
    expect(screen.getByRole('button', { name: 'Mode' })).toBeInTheDocument();
  });
});

describe('Confidence', () => {
  it('pairs each level with its words and an icon', () => {
    const { container, rerender } = render(<Confidence level="high" />);
    expect(screen.getByText('Confident')).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    rerender(<Confidence level="low" />);
    expect(screen.getByText('A best guess')).toBeInTheDocument();
  });
});

describe('Working', () => {
  it('only shows the clock once the wait is worth mentioning', () => {
    const { rerender } = render(<Working label="Thinking" seconds={3} />);
    expect(screen.queryByText('3s')).not.toBeInTheDocument();
    rerender(<Working label="Thinking" seconds={4} />);
    expect(screen.getByText('4s')).toBeInTheDocument();
  });
});

describe('DecimalInput', () => {
  function Dose({
    start = '',
    onValue,
    ...limits
  }: {
    start?: string;
    onValue?: (text: string) => void;
    min?: number;
    max?: number;
    step?: number | 'any';
  }) {
    const [dose, setDose] = useState(start);
    return (
      <>
        <Field label="Dose (g)">
          <DecimalInput
            {...limits}
            value={dose}
            onChange={(text) => {
              setDose(text);
              onValue?.(text);
            }}
          />
        </Field>
        <button onClick={() => setDose('20')}>Use profile</button>
        <output>{dose}</output>
      </>
    );
  }
  const input = () => screen.getByLabelText<HTMLInputElement>('Dose (g)');

  it.each(['18,3', '18.3'])('reads %s as 18.3, and shows it as typed until blur', async (typed) => {
    render(<Dose />);
    await userEvent.type(input(), typed);
    expect(input()).toHaveValue(typed);
    expect(screen.getByRole('status')).toHaveTextContent(/^18\.3$/);
    await userEvent.tab();
    expect(input()).toHaveValue('18.3');
  });

  it('takes a pasted decimal comma', async () => {
    render(<Dose />);
    await userEvent.click(input());
    await userEvent.paste(' 18,3 ');
    expect(screen.getByRole('status')).toHaveTextContent(/^18\.3$/);
  });

  it.each(['１８．３', '１８，３', '١٨٫٣', '۱۸٫۳'])('reads %s as 18.3', async (typed) => {
    render(<Dose />);
    await userEvent.type(input(), typed);
    expect(screen.getByRole('status')).toHaveTextContent(/^18\.3$/);
    await userEvent.tab();
    expect(input()).toHaveValue('18.3');
  });

  it('leaves IME text alone until it is finished, then reads it', () => {
    render(<Dose start="20" />);
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: 'じゅう' } });
    expect(input()).toHaveValue('じゅう');
    expect(screen.getByRole('status')).toHaveTextContent(/^20$/);
    fireEvent.change(input(), { target: { value: '１０' } });
    fireEvent.compositionEnd(input());
    expect(screen.getByRole('status')).toHaveTextContent(/^10$/);
  });

  it('goes back to the last number when an IME finishes on something else', () => {
    render(<Dose start="20" />);
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: 'じゅう' } });
    fireEvent.compositionEnd(input());
    expect(input()).toHaveValue('20');
  });

  it('ignores letters and a second separator', async () => {
    render(<Dose />);
    await userEvent.type(input(), '1a8,3.5g');
    expect(input()).toHaveValue('18,35');
  });

  it('takes a negative number', async () => {
    render(<Dose />);
    await userEvent.type(input(), '-2,5');
    expect(screen.getByRole('status')).toHaveTextContent(/^-2\.5$/);
  });

  it('counts a lone sign or separator as empty, and blocks saving it', async () => {
    const onValue = vi.fn();
    render(<Dose onValue={onValue} />);
    await userEvent.type(input(), '-');
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(input()).toBeInvalid();
    await userEvent.tab();
    expect(input()).toHaveValue('');
    expect(input()).toBeValid();
  });

  it('shows a value changed from outside over what was typed', async () => {
    render(<Dose />);
    await userEvent.type(input(), '18,');
    // Not a click, which would blur the field first.
    fireEvent.click(screen.getByRole('button', { name: 'Use profile' }));
    expect(input()).toHaveValue('20');
  });

  it('is invalid past a limit or off the step', async () => {
    render(<Dose min={1} max={50} step={0.1} />);
    for (const [typed, problem] of [
      ['0,5', 'Must be 1 or more.'],
      ['183', 'Must be 50 or less.'],
      ['18,35', 'Must be in steps of 0.1, counted from 1.'],
      ['18,3', ''],
    ]) {
      await userEvent.clear(input());
      await userEvent.type(input(), typed);
      expect(input().validationMessage).toBe(problem);
    }
  });

  it('takes any decimal with no min to count steps from', async () => {
    render(<Dose step={0.1} />);
    await userEvent.type(input(), '18,25');
    expect(input()).toBeValid();
  });

  it('steps with the arrow keys, and stops at the limits', async () => {
    render(<Dose start="49.8" min={1} max={50} step={0.1} />);
    await userEvent.type(input(), '{ArrowUp}');
    expect(input()).toHaveValue('49.9');
    await userEvent.type(input(), '{ArrowUp}{ArrowUp}');
    expect(input()).toHaveValue('50');
    await userEvent.type(input(), '{ArrowDown}');
    expect(input()).toHaveValue('49.9');
  });

  it('steps from the number held when there is no min', async () => {
    render(<Dose start="5" step={2} />);
    await userEvent.type(input(), '{ArrowUp}');
    expect(input()).toHaveValue('7');
  });
});

describe('NumberInput', () => {
  function Dose({ onValue }: { onValue?: (n: number) => void }) {
    const [dose, setDose] = useState(18);
    return (
      <>
        <Field label="Dose (g)" hint="Grams in.">
          <NumberInput
            step="0.1"
            min={5}
            max={25}
            value={dose}
            onChange={(n) => {
              setDose(n);
              onValue?.(n);
            }}
          />
        </Field>
        <output>{dose}</output>
      </>
    );
  }

  it('is tied to its label and hint like a native input', () => {
    render(<Dose />);
    const input = screen.getByLabelText('Dose (g)');
    expect(input).toHaveRole('textbox');
    expect(input).toHaveAccessibleDescription('Grams in.');
  });

  it('can be cleared and typed into again, without snapping to 0', async () => {
    const onValue = vi.fn();
    render(<Dose onValue={onValue} />);
    const input = screen.getByLabelText('Dose (g)');
    await userEvent.clear(input);
    expect(input).toHaveValue('');
    expect(onValue).not.toHaveBeenCalled();
    await userEvent.type(input, '20.5');
    expect(input).toHaveValue('20.5');
    expect(screen.getByRole('status')).toHaveTextContent('20.5');
  });

  it('takes a decimal comma', async () => {
    render(<Dose />);
    const input = screen.getByLabelText('Dose (g)');
    await userEvent.clear(input);
    await userEvent.type(input, '20,5');
    expect(screen.getByRole('status')).toHaveTextContent('20.5');
    await userEvent.tab();
    expect(input).toHaveValue('20.5');
  });

  it('goes back to the last number when left empty', async () => {
    render(<Dose />);
    const input = screen.getByLabelText('Dose (g)');
    await userEvent.clear(input);
    await userEvent.tab();
    expect(input).toHaveValue('18');
  });
});

describe('NumberInput limits', () => {
  function Ratio({ onValue }: { onValue: (n: number) => void }) {
    const [ratio, setRatio] = useState(2);
    return (
      <Field label="Ratio">
        <NumberInput
          min={1}
          max={5}
          step={0.5}
          value={ratio}
          onChange={(n) => {
            setRatio(n);
            onValue(n);
          }}
        />
      </Field>
    );
  }

  it('passes on nothing out of range while typing, and holds to the limit on blur', async () => {
    const onValue = vi.fn();
    render(<Ratio onValue={onValue} />);
    const input = screen.getByLabelText('Ratio');
    await userEvent.clear(input);
    await userEvent.type(input, '7');
    expect(onValue).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(onValue).toHaveBeenLastCalledWith(5);
    expect(input).toHaveValue('5');
  });

  it('rounds what was typed to the step on blur', async () => {
    const onValue = vi.fn();
    render(<Ratio onValue={onValue} />);
    const input = screen.getByLabelText('Ratio');
    await userEvent.clear(input);
    await userEvent.type(input, '2.3');
    await userEvent.tab();
    expect(input).toHaveValue('2.5');
  });

  it('leaves the value alone when the field is only passed through', async () => {
    const onValue = vi.fn();
    render(<Ratio onValue={onValue} />);
    await userEvent.click(screen.getByLabelText('Ratio'));
    await userEvent.tab();
    expect(onValue).not.toHaveBeenCalled();
  });
});

describe('NumberInput out of range', () => {
  function Ratio({
    onAdjust,
  }: {
    onAdjust: (typed: number, fitted: number, why: 'range' | 'step') => void;
  }) {
    const [ratio, setRatio] = useState(2);
    return (
      <Field label="Ratio">
        <NumberInput
          min={1}
          max={5}
          step={0.5}
          value={ratio}
          onChange={setRatio}
          onAdjust={onAdjust}
        />
      </Field>
    );
  }

  it('is marked invalid while it holds a number past its limits', async () => {
    render(<Ratio onAdjust={() => {}} />);
    const input = screen.getByLabelText('Ratio');
    await userEvent.clear(input);
    await userEvent.type(input, '8');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await userEvent.tab();
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('says when it changed what was typed, and whether the step or a limit did', async () => {
    const onAdjust = vi.fn();
    render(<Ratio onAdjust={onAdjust} />);
    const input = screen.getByLabelText('Ratio');
    await userEvent.clear(input);
    await userEvent.type(input, '2.3');
    await userEvent.tab();
    expect(onAdjust).toHaveBeenLastCalledWith(2.3, 2.5, 'step');
    await userEvent.clear(input);
    await userEvent.type(input, '8');
    await userEvent.tab();
    expect(onAdjust).toHaveBeenLastCalledWith(8, 5, 'range');
  });

  it('says nothing when what was typed is already on a step', async () => {
    const onAdjust = vi.fn();
    render(<Ratio onAdjust={onAdjust} />);
    const input = screen.getByLabelText('Ratio');
    await userEvent.clear(input);
    await userEvent.type(input, '3.5');
    await userEvent.tab();
    expect(onAdjust).not.toHaveBeenCalled();
    expect(input).toHaveValue('3.5');
  });
});

describe('NumberInput holding a value past its limits', () => {
  it('is marked invalid before anything is typed', () => {
    render(
      <Field label="Dose (g)">
        <NumberInput min={6} max={30} step={0.1} value={5.5} onChange={() => {}} />
      </Field>,
    );
    expect(screen.getByLabelText('Dose (g)')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('fitNumber', () => {
  it('clamps, and rounds to the step counted from min', () => {
    expect(fitNumber(7, { min: 1, max: 5, step: 0.5 })).toBe(5);
    expect(fitNumber(0.2, { min: 1, max: 5, step: 0.5 })).toBe(1);
    expect(fitNumber(2.74, { min: 1, max: 5, step: 0.5 })).toBe(2.5);
    expect(fitNumber(18.25, { min: 5, max: 25, step: '0.1' })).toBe(18.3);
    expect(fitNumber(0.3, { step: 0.1 })).toBe(0.3);
    // No step means 1, as it does to the browser.
    expect(fitNumber(5.4, { min: 1, max: 60 })).toBe(5);
    expect(fitNumber(5.6, {})).toBe(6);
    expect(fitNumber(12.345, { step: 'any' })).toBe(12.345);
    expect(fitNumber(0.8, { min: 0.25, step: 0.5 })).toBe(0.75);
  });
});

describe('Skeleton', () => {
  afterEach(() => vi.useRealTimers());

  it('stays out of sight until a load has taken long enough to notice', () => {
    vi.useFakeTimers();
    render(<Skeleton label="Loading shots" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole('status')).toHaveTextContent('Loading shots');
    expect(document.querySelectorAll('.skeleton-line')).toHaveLength(4);
  });
});
