import BrandRing from './BrandRing';
import { FellowMark } from './NavIcons';

// While Fellow is asked for something: dots light in turn from Mousetail to Fellow.
export default function AskingFellow({ label = 'Asking Fellow' }: { label?: string }) {
  return (
    <div className="asking-fellow">
      <div className="asking-fellow-line" aria-hidden="true">
        <span className="asking-fellow-ring">
          <BrandRing />
        </span>
        <span className="asking-fellow-dots">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <FellowMark animate={false} className="asking-fellow-fellow" />
      </div>
      <p className="m-0">{label}</p>
    </div>
  );
}
