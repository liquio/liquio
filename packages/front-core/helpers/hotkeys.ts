import hotkeys from 'hotkeys-js';

const FORM_TAGS = ['INPUT', 'TEXTAREA', 'SELECT'];

// By default hotkeys-js fires shortcuts from checkboxes, radios, buttons and other non-text inputs;
// here every editable form control keeps its key presses, whatever its type.
hotkeys.filter = (event) => {
  const target = event.target as HTMLElement & { readOnly?: boolean };

  return !(target.isContentEditable || (FORM_TAGS.includes(target.tagName) && !target.readOnly));
};

export default hotkeys;
