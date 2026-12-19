import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { Field, type FieldProps } from './Field';

// Component tests of the shared field's password handling (decision #343). A controlled input's text is mirrored by
// React into the input's `value` attribute, the page markup, where "Save page as", DevTools and CSS attribute selectors
// can read it. A password field must keep its text in the DOM property only. These tests prove that, and that every
// other field is drawn as before.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A made-up password, never a real one. */
const typed = 'Made-up-Pw-9a';

/**
 * Holds the field's text as a screen does, with a button that empties it the way a screen empties a password field
 * after a refusal (F-1, row 84).
 */
function Sample({ type, initial = '' }: { readonly type: FieldProps['type']; readonly initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <Field id="secret" label="Password" type={type} value={value} onChange={setValue} />
      <output data-testid="state">{value}</output>
      <button type="button" onClick={() => setValue('')}>
        Empty
      </button>
    </>
  );
}

const field = () => screen.getByLabelText<HTMLInputElement>('Password');
const state = () => screen.getByTestId('state').textContent;

describe('Field, password (decision #343)', () => {
  it('#343: keeps the typed password out of the value attribute, in the property and the state only', async () => {
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'error');
    render(<Sample type="password" />);

    // Starts empty.
    expect(field().value).toBe('');
    await user.type(field(), typed);

    // The page markup never holds the text: no `value` attribute at all, so nothing to save, inspect or match.
    expect(field().getAttribute('value') ?? '').toBe('');
    expect(field().value).toBe(typed);
    expect(state()).toBe(typed);
    // No controlled/uncontrolled warning from React.
    expect(warn).not.toHaveBeenCalled();
  });

  it('#343: empties the field when the screen sets an empty value', async () => {
    const user = userEvent.setup();
    render(<Sample type="password" />);
    await user.type(field(), typed);

    await user.click(screen.getByRole('button', { name: 'Empty' }));

    expect(field().value).toBe('');
    expect(state()).toBe('');
  });

  it('#343: a value filled in by the browser (autofill, a password manager) reaches the screen through the input event', () => {
    render(<Sample type="password" />);

    // A password manager sets the property and fires `input`, which is what fireEvent.input does.
    fireEvent.input(field(), { target: { value: typed } });

    expect(state()).toBe(typed);
    expect(field().getAttribute('value') ?? '').toBe('');
  });

  it('#343: shows a value the screen starts with, still without the attribute', () => {
    render(<Sample type="password" initial={typed} />);

    expect(field().value).toBe(typed);
    expect(field().getAttribute('value') ?? '').toBe('');
  });

  it('#343: still hands the input to the ref the screen passes (to move focus into it)', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Field id="secret" label="Password" type="password" value="" onChange={() => {}} ref={ref} />);

    expect(ref.current).toBe(field());
  });
});

describe('Field, other types (decision #343: unchanged)', () => {
  it('#343: a text field stays a controlled input, its value mirrored as before', async () => {
    const user = userEvent.setup();
    render(<Sample type="text" />);

    await user.type(field(), 'Cheese');
    expect(field().value).toBe('Cheese');
    // React's usual attribute syncing still applies to fields that hold nothing secret.
    expect(field().getAttribute('value')).toBe('Cheese');

    await user.click(screen.getByRole('button', { name: 'Empty' }));
    expect(field().value).toBe('');
  });
});
