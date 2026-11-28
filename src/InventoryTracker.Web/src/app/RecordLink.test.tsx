import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import type { Role } from '../session/session';
import { SessionProvider } from '../session/SessionContext';
import { RecordNotFoundScreen, recordKinds, type RecordKind } from './NotFoundScreen';
import { TitledScreen, usePageTitle } from './pageTitle';
import { RecordLink } from './RecordLink';
import { expectedTitle, signInAs, stubApiForEachTest } from './testSupport';

// Component tests of the shared pieces screen tasks use: RecordLink (AC-36.5), the record Not found screen (F-12,
// design 16.34) and the page title a screen sets for itself (design 12.2).
const stubs = stubApiForEachTest();

/** Draws a component inside the session and a router, as the frame would. */
function drawn(children: ReactNode) {
  // MemoryRouter is a router that keeps its address in memory instead of the address bar: enough for links to work.
  return render(
    <SessionProvider>
      <MemoryRouter>{children}</MemoryRouter>
    </SessionProvider>,
  );
}

describe('AC-36.5: RecordLink', () => {
  // AC-36.5, the Stock example: "order #12" is a link for W, P and M and plain text for a Seller-only user.
  it.each<[Role, boolean]>([
    ['Warehouse', true],
    ['Production', true],
    ['Manager', true],
    ['Seller', false],
  ])('order #12 for %s is a link: %s', async (role, isLink) => {
    await signInAs(stubs, [role]);
    drawn(
      <p>
        1,020 kg (<RecordLink to="/production-orders/12">order #12</RecordLink>)
      </p>,
    );

    expect(screen.getByText(/order #12/)).toBeTruthy();
    const link = screen.queryByRole('link', { name: 'order #12' });
    expect(link !== null).toBe(isLink);
    if (link !== null) {
      expect(link.getAttribute('href')).toBe('/production-orders/12');
    }
  });

  // Design 12.10: a Production-only user sees no link to a sales order anywhere.
  it('is text for a sales order and a Production-only user', async () => {
    await signInAs(stubs, ['Production']);
    drawn(<RecordLink to="/sales-orders/2">sales order #2</RecordLink>);

    expect(screen.getByText('sales order #2')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  // A link with a query string (AC-42.4's "See pending returns") follows the same rule.
  it('keeps the query string of a link', async () => {
    await signInAs(stubs, ['Warehouse']);
    drawn(<RecordLink to="/returns?status=Pending">See pending returns</RecordLink>);

    expect(screen.getByRole('link', { name: 'See pending returns' }).getAttribute('href')).toBe('/returns?status=Pending');
  });
});

describe('F-12, design 16.34: a record that is not found', () => {
  // Design 16.34: "{Kind} not found", the API's message word for word, and "See all {plural}".
  it('shows "Order not found", the API message and the list link', async () => {
    await signInAs(stubs, ['Manager']);
    drawn(
      <TitledScreen defaultTitle="Order #99">
        <RecordNotFoundScreen record="production-order" message="Order #99 not found." />
      </TitledScreen>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Order not found' })).toBeTruthy();
    expect(screen.getByText('Order #99 not found.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See all production orders' }).getAttribute('href')).toBe('/production-orders');
    await waitFor(() => expect(document.title).toBe(expectedTitle('Order not found')));
  });

  // Design 16.34: every kind's title and link.
  it.each<[RecordKind, string, string, string]>([
    ['production-order', 'Order not found', 'See all production orders', '/production-orders'],
    ['complementary-order', 'Complementary order not found', 'See all complementary orders', '/complementary-orders'],
    ['return', 'Return not found', 'See all returns', '/returns'],
    ['customer', 'Customer not found', 'See all customers', '/customers'],
    ['sales-order', 'Sales order not found', 'See all sales orders', '/sales-orders'],
    ['unit', 'Unit not found', 'See all units', '/units'],
    ['item', 'Item not found', 'See all items', '/items'],
    ['user', 'User not found', 'See all users', '/users'],
  ])('%s', async (record, title, link, path) => {
    await signInAs(stubs, ['Manager']);
    drawn(<RecordNotFoundScreen record={record} message="Not found." />);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
    expect(screen.getByRole('link', { name: link }).getAttribute('href')).toBe(path);
  });

  it('covers every kind of record', () => {
    expect(Object.keys(recordKinds)).toHaveLength(8);
  });

  // AC-37.1: the API's message is text, never HTML.
  it('prints the message as text', async () => {
    await signInAs(stubs, ['Manager']);
    const view = drawn(<RecordNotFoundScreen record="customer" message="<b>Customer</b> #4 not found." />);

    expect(screen.getByText('<b>Customer</b> #4 not found.')).toBeTruthy();
    expect(view.container.querySelector('b')).toBeNull();
  });
});

describe('design 12.2: a screen sets its own page title', () => {
  /** A screen whose title waits for its record, as a customer's does. */
  function CustomerLike() {
    const [name, setName] = useState<string | null>(null);
    usePageTitle(name);
    return (
      <button type="button" onClick={() => setName('Deli Norte (#4)')}>
        Load
      </button>
    );
  }

  // Decision #264: the route table's title shows until the screen knows the record's; then the screen's shows.
  it('shows the route table title, then the screen title', async () => {
    drawn(
      <TitledScreen defaultTitle="Customer (#4)">
        <CustomerLike />
      </TitledScreen>,
    );
    await waitFor(() => expect(document.title).toBe(expectedTitle('Customer (#4)')));

    await userEvent.setup().click(screen.getByRole('button', { name: 'Load' }));

    await waitFor(() => expect(document.title).toBe(expectedTitle('Deli Norte (#4)')));
  });

  // When the screen goes, its title goes with it.
  it('goes back to the route table title when the screen goes', async () => {
    function Toggle() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShown(false)}>
            Hide
          </button>
          {shown ? <Titled /> : null}
        </>
      );
    }
    function Titled() {
      usePageTitle('Order not found');
      return null;
    }
    drawn(
      <TitledScreen defaultTitle="Order #99">
        <Toggle />
      </TitledScreen>,
    );
    await waitFor(() => expect(document.title).toBe(expectedTitle('Order not found')));

    await userEvent.setup().click(screen.getByRole('button', { name: 'Hide' }));

    await waitFor(() => expect(document.title).toBe(expectedTitle('Order #99')));
  });
});
