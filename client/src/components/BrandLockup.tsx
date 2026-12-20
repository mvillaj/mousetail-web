import { DROP, WORD } from './brandMark';

// The drop is always house orange, not the action colour, which sinks into the ink on Sesame and Black. `pour` is for the hero only.
export default function BrandLockup({
  heading = false,
  pour = false,
}: {
  heading?: boolean;
  pour?: boolean;
}) {
  const Name = (heading ? 'h1' : 'div') as 'h1' | 'div';
  return (
    <div className={pour ? 'brand-lockup brand-pour' : 'brand-lockup'}>
      <Name className="brand-name">
        <span className="sr-only">mousetail</span>
        <svg className="brand-mark" viewBox="0 0 1289 292" aria-hidden="true">
          <path className="brand-drop" d={DROP} />
          <path className="brand-word" d={WORD} fillRule="evenodd" />
        </svg>
      </Name>
    </div>
  );
}
