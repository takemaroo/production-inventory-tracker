/**
 * A stand-in for the browser's modal dialog, for component tests only (T-046). Not part of the front end: only test
 * files import it.
 *
 * The simulated test page (jsdom) has the `<dialog>` element and its `open` attribute, but not `showModal()` or
 * `close()`, and it has no top layer and no inert page behind a modal. The stand-in gives the two methods the least
 * that lets the Dialog component run: `showModal()` sets `open` and puts the dialog on top of {@link topLayer},
 * `close()` removes both. The top layer itself, the inert page and the dark ground are the browser's, so they are
 * checked in Edge (e2e/idle.spec.ts), never here.
 */
import { afterAll, afterEach, beforeAll } from 'vitest';

/**
 * The dialogs opened with `showModal()` and not yet closed, oldest first, as the browser stacks them in its top
 * layer: the last one is drawn above the others.
 */
export const topLayer: HTMLDialogElement[] = [];

/** Installs the stand-in for every test of the file that calls it, and removes it after the last one. */
export function standInForModalDialogs(): void {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      // As in the browser, opening a dialog that is already open as a modal does nothing.
      if (this.open) {
        return;
      }
      this.setAttribute('open', '');
      topLayer.push(this);
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      const index = topLayer.indexOf(this);
      if (index !== -1) {
        topLayer.splice(index, 1);
      }
    };
  });

  afterEach(() => {
    topLayer.length = 0;
  });

  afterAll(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
}
