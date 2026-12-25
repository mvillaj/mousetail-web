import type { ReactNode } from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import CardMenu, { type CardMenuItem } from './CardMenu';

// The top of a machine's or grinder's card: its name, whether it's the default, and its menu.
export default function EquipmentCardHead({
  kind,
  name,
  meta,
  isDefault,
  onMakeDefault,
  onEdit,
  onRemove,
}: {
  kind: 'machine' | 'grinder';
  name: string;
  meta?: ReactNode;
  isDefault: boolean;
  onMakeDefault: () => void;
  onEdit?: () => void;
  onRemove: () => void;
}) {
  const items: CardMenuItem[] = [
    { label: 'Remove', icon: Trash2, onSelect: onRemove, danger: true },
  ];
  if (onEdit) items.unshift({ label: 'Edit', icon: Pencil, onSelect: onEdit });
  if (!isDefault) items.unshift({ label: 'Make default', icon: Check, onSelect: onMakeDefault });

  return (
    <div className="equipment-card-head">
      <div>
        <h2 className="equipment-card-name">{name}</h2>
        <div className="equipment-card-byline">
          {meta ? <p className="equipment-card-meta">{meta}</p> : null}
          {isDefault ? (
            <p className="equipment-card-default">
              <Check aria-hidden="true" />
              Default {kind}
            </p>
          ) : null}
        </div>
      </div>
      <CardMenu label={`More for ${name}`} items={items} />
    </div>
  );
}
