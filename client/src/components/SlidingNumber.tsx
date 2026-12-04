import * as m from 'motion/react-m';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

// aria-hidden: the value MUST also be in the page as text. Digits key by place so 9→10 adds a digit rather than shuffling.
export function SlidingNumber({ value, className }: { value: string; className?: string }) {
  const [whole, fraction] = value.split('.', 2) as [string, string | undefined];
  const places = [
    ...[...whole].map((ch, i) => ({ ch, key: `w${whole.length - 1 - i}` })),
    ...(fraction === undefined
      ? []
      : [{ ch: '.', key: 'point' }, ...[...fraction].map((ch, i) => ({ ch, key: `f${i}` }))]),
  ];

  return (
    <span className={`sliding-number${className ? ` ${className}` : ''}`} aria-hidden="true">
      {places.map(({ ch, key }) =>
        /\d/.test(ch) ? (
          <span key={key} className="sliding-digit" data-digit={ch}>
            <m.span
              className="sliding-reel"
              initial={false}
              animate={{ y: `${-Number(ch) * 10}%` }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            >
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </m.span>
          </span>
        ) : (
          <span key={key}>{ch}</span>
        ),
      )}
    </span>
  );
}
