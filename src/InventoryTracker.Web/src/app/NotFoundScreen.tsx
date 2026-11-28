/**
 * Design 16.34 (F-12): what shows when there is nothing at an address. Two cases:
 *
 * - {@link PageNotFoundScreen}: an address the front end does not know at all, or one whose number or id cannot be a
 *   record (`/production-orders/abc`). The route table finds these before any request (architecture 17).
 * - {@link RecordNotFoundScreen}: a record address whose `GET` answered `404` (`/production-orders/99`). The screen
 *   tasks draw it in place of their record, with the API's message.
 *
 * Design 15 gives both the "message pattern" and no mockup: the title, the text, then the link, with the mockups' page
 * heading and text classes, as Not allowed (src/app/NotAllowedScreen.tsx).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { SafeText } from '../components/SafeText';
import { homePath } from '../session/signInAddress';
import { usePageTitle } from './pageTitle';

/** Design 16.34 and 18.1: the page title for an address the front end does not know. */
export const pageNotFoundTitle = 'Page not found';

/** Design 16.34 and 18.1: its sentence. */
export const pageNotFoundText = 'There is no screen at this address.';

/** The shared layout: title, one paragraph, one link. */
function NotFoundLayout({ title, text, link }: { readonly title: string; readonly text: ReactNode; readonly link: ReactNode }) {
  usePageTitle(title);
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{title}</h1>
        </div>
      </div>
      <p className="lead-text">{text}</p>
      <p>{link}</p>
    </>
  );
}

/** Design 16.34: "Page not found", "There is no screen at this address.", "Go to Stock". Sends no request. */
export function PageNotFoundScreen() {
  return <NotFoundLayout title={pageNotFoundTitle} text={pageNotFoundText} link={<Link to={homePath}>Go to Stock</Link>} />;
}

/**
 * The kinds of record design 16.34 names, each with its title word and its list. The title is "{Kind} not found" and
 * the link "See all {plural noun}".
 */
export const recordKinds = {
  'production-order': { kind: 'Order', plural: 'production orders', listPath: '/production-orders' },
  'complementary-order': { kind: 'Complementary order', plural: 'complementary orders', listPath: '/complementary-orders' },
  return: { kind: 'Return', plural: 'returns', listPath: '/returns' },
  customer: { kind: 'Customer', plural: 'customers', listPath: '/customers' },
  'sales-order': { kind: 'Sales order', plural: 'sales orders', listPath: '/sales-orders' },
  unit: { kind: 'Unit', plural: 'units', listPath: '/units' },
  item: { kind: 'Item', plural: 'items', listPath: '/items' },
  user: { kind: 'User', plural: 'users', listPath: '/users' },
} as const;

/** A record kind of {@link recordKinds}, for example `'production-order'`. */
export type RecordKind = keyof typeof recordKinds;

/** The props of {@link RecordNotFoundScreen}. */
export interface RecordNotFoundScreenProps {
  readonly record: RecordKind;
  /** The `detail` of the API's `404`, word for word (F-1), for example "Order #99 not found." */
  readonly message: string;
}

/**
 * F-12, design 16.34: a record whose `GET` answered `404`. For example "Order not found", the API's "Order #99 not
 * found." (as text, design 12.8), and "See all production orders". A user who could open the record can open its list
 * too (the lists have the same roles in design 12.1), so the link is always a link.
 */
export function RecordNotFoundScreen({ record, message }: RecordNotFoundScreenProps) {
  const { kind, plural, listPath } = recordKinds[record];
  return (
    <NotFoundLayout
      title={`${kind} not found`}
      text={<SafeText text={message} />}
      link={<Link to={listPath}>See all {plural}</Link>}
    />
  );
}
