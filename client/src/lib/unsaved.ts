// What a reload would lose, so an update never applies over it. Doubtful cases count as unsaved: the banner still offers the update.

let holds = 0;

// Counts as unsaved until the returned function is called.
export function holdUnsaved(): () => void {
  holds += 1;
  let held = true;
  return () => {
    if (held) holds -= 1;
    held = false;
  };
}

// Covers forms with no leave guard. A field counts until its form leaves the page, saved or not.
let editedFields: Element[] = [];

function onInput(e: Event) {
  const field = e.target;
  if (!(field instanceof Element)) return;
  editedFields = editedFields.filter((f) => f.isConnected && f !== field);
  editedFields.push(field);
}

if (typeof document !== 'undefined') document.addEventListener('input', onInput, true);

export function hasUnsavedWork(): boolean {
  return (
    holds > 0 ||
    editedFields.some((f) => f.isConnected) ||
    document.querySelector('[role="dialog"]') !== null
  );
}
