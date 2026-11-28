import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useSession } from '../session/SessionContext';
import { canOpen } from './access';

/** The props of {@link RecordLink}. */
export interface RecordLinkProps {
  /** The record's screen address, for example "/production-orders/12". */
  readonly to: string;
  /** What the link says, for example "order #12". */
  readonly children: ReactNode;
  /** A class for the link, for example "row-link" for a table row's lead link (design 12.6). */
  readonly className?: string;
}

/**
 * AC-36.5, design 12.10, architecture 17: a reference to a record. It is a link when the user's roles can open the
 * record's address, and plain text when they cannot: on Stock a Seller-only user sees "order #12" as text, while
 * Warehouse, Production and Manager users get a link. The answer comes from the route table, the same rules that
 * guard the screen itself, so a link never leads to Not allowed.
 *
 * `Link` is React Router's link: an ordinary `<a href>` (so it can be opened in a new tab, and it is a Tab stop), whose
 * click changes the address and the screen without loading a new document.
 */
export function RecordLink({ to, children, className }: RecordLinkProps) {
  const user = useSession();
  if (user !== null && canOpen(user.roles, to)) {
    return (
      <Link to={to} className={className}>
        {children}
      </Link>
    );
  }
  return <>{children}</>;
}
