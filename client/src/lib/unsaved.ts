// What a reload would lose, so an update never applies over it. Doubtful cases count as unsaved: the menus still offer the update.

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

// Without open dialogs, for a move the person chose: the menu it came from is one.
export const workInProgress = () => holds > 0 || editedFields.some((f) => f.isConnected);

export function hasUnsavedWork(): boolean {
  return workInProgress() || document.querySelector('[role="dialog"]') !== null;
}

let discarding = false;

// They agreed to lose it, so a leave guard MUST NOT ask a second time.
export const isDiscarding = () => discarding;

// Asks before a reload they chose.
export function confirmDiscard(message: string): boolean {
  if (!workInProgress()) return true;
  discarding = window.confirm(message);
  return discarding;
}
