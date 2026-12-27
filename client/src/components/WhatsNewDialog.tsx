import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { Announcement } from '../lib/announcements';
import { longDate } from '../lib/format';
import { useTheme } from '../lib/theme';
import { Modal } from './ui';

function ActionLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="text-action">
      {label}
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}

// Its links don't close it: useWhatsNew does, as the new page replaces the one behind it.
export default function WhatsNewDialog({
  announcement: { publishedOn, featured, improvements },
  onClose,
}: {
  announcement: Announcement;
  onClose: () => void;
}) {
  const { resolved } = useTheme();
  return (
    <Modal
      title="What’s new in Mousetail"
      overline={<time dateTime={publishedOn}>{longDate(publishedOn)}</time>}
      onClose={onClose}
      footer={
        <>
          <Link to="/changelog" className="btn btn-text">
            View changelog
          </Link>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      {featured ? (
        <section className="whats-new-featured">
          {featured.image ? (
            <img
              src={featured.image[resolved]}
              alt={featured.image.alt}
              width={featured.image.width}
              height={featured.image.height}
            />
          ) : null}
          <h3>{featured.title}</h3>
          <p>{featured.description}</p>
          {featured.action ? <ActionLink {...featured.action} /> : null}
        </section>
      ) : null}
      {improvements.length > 0 ? (
        <ul className="whats-new-list">
          {improvements.map(({ icon: Icon, title, description, action }) => (
            <li key={title}>
              <Icon aria-hidden="true" />
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
                {action ? <ActionLink {...action} /> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Modal>
  );
}
