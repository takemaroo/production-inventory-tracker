import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { LineInputCell, type LineInputCellProps } from './LineInputCell';
import { LineTable, type LineTableColumn } from './LineTable';

// Component tests of the shared line-input cell (decision #328 b; design 12.4, 12.7, 17.5, 19, 20.3). The screens that
// use it (Send materials, Complete order, Request extra material) prove it with their own rows; these tests prove what
// the cell itself draws: the name from two ids, the description, the unit and the message.
afterEach(cleanup);

/** The props every sample shares: Send materials' "Quantity to send" cell for Cheese. */
const cheeseCell = {
  id: 'quantity-3',
  header: 'Quantity to send',
  headingId: 'col-quantity',
  rowNameId: 'material-3',
} as const;

/** The sample table's two columns; the input's column heading has the id the input is named by. */
const columns: readonly LineTableColumn[] = [
  { key: 'material', header: 'Material' },
  { key: 'quantity', header: 'Quantity to send', id: cheeseCell.headingId },
];

/**
 * Draws one row of a line table, the material cell and the input cell, as a screen does. The typed text is held here,
 * as the screen holds it (the cell is a controlled input).
 */
function Sample(props: Pick<LineInputCellProps, 'unit' | 'errors'>) {
  const [value, setValue] = useState('');
  return (
    <LineTable caption="Materials for order #12" columns={columns}>
      <tr role="row">
        <td role="cell" className="lead" id={cheeseCell.rowNameId} data-label="Material">
          Cheese
        </td>
        <LineInputCell {...cheeseCell} {...props} value={value} onChange={setValue} />
      </tr>
    </LineTable>
  );
}

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Quantity to send Cheese' });

describe('LineInputCell (design 12.7, 19, 20.3)', () => {
  // Design 19: "inputs in line tables are labelled by their column heading plus the row's material". Design 12.7: a
  // text field with inputmode="decimal", which keeps what is typed as typed. Design 16.8, 17.5: the unit beside the
  // input, read after the name through aria-describedby. Design 20.3: the cell carries its heading for the phone layout.
  it('names the input by its heading and row, keeps the typed text, and describes it by its unit', async () => {
    render(<Sample unit="kg" errors={undefined} />);

    const field = input();
    expect(field.getAttribute('aria-labelledby')).toBe('col-quantity material-3');
    expect([field.id, field.name, field.type, field.getAttribute('inputmode')]).toEqual([
      'quantity-3',
      'quantity-3',
      'text',
      'decimal',
    ]);
    expect(field.getAttribute('aria-describedby')).toBe('quantity-3-unit');
    expect(document.getElementById('quantity-3-unit')?.textContent).toBe('kg');
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    const cell = field.closest('td');
    expect([cell?.getAttribute('role'), cell?.className, cell?.getAttribute('data-label')]).toEqual([
      'cell',
      'wide',
      'Quantity to send',
    ]);

    await userEvent.setup().type(field, '1,5');
    expect(field.value).toBe('1,5');
  });

  // Design 12.4, 17.5, 19: a row with a message is aria-invalid, and the message ("Error: " is the stylesheet's) sits
  // under the input, named first in aria-describedby, then the unit. Several messages are joined with a space.
  it('shows the row message under the input and names it first in the description', () => {
    render(<Sample unit="kg" errors={['Enter a number such as 995 or 995.5.', 'Second.']} />);

    const field = input();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe('quantity-3-error quantity-3-unit');
    const message = document.getElementById('quantity-3-error');
    expect([message?.tagName, message?.className, message?.textContent]).toEqual([
      'P',
      'error',
      'Enter a number such as 995 or 995.5. Second.',
    ]);
  });

  // Design 16.10: Request extra material shows the unit in a column of its own, so the cell draws no unit and the
  // input is described by its message alone; an empty message list is no message.
  it('draws no unit when none is given', () => {
    const { rerender } = render(<Sample errors={[]} />);
    expect(input().hasAttribute('aria-describedby')).toBe(false);
    expect(document.getElementById('quantity-3-unit')).toBeNull();
    expect(input().hasAttribute('aria-invalid')).toBe(false);

    rerender(<Sample errors={['Requested amount must be greater than 0.']} />);
    expect(input().getAttribute('aria-describedby')).toBe('quantity-3-error');
  });
});
