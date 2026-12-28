/** Opening a dialog that another part of the app holds. */

export type DialogName = 'revision';
const requests = new EventTarget();

export const requestDialog = (name: DialogName) =>
  void requests.dispatchEvent(new Event(name));

export const onDialogRequest = (name: DialogName, open: () => void) =>
  requests.addEventListener(name, open);
