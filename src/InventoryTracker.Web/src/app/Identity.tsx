import { SafeText } from '../components/SafeText';
import type { SessionUser } from '../session/session';

/**
 * AC-34.2, design 12.2 and 18.1: who is signed in, "{email} ({roles joined with ", "})", for example
 * "maria.lopez@example.com (Manager)" or "jorge.ibarra@example.com (Warehouse, Production)". The roles are in the order
 * the sign-in response gave them, which is the API's role order. The email is the API's text, so it is a SafeText
 * (design 12.8); the role names are the front end's own four words (src/session/session.ts keeps only those).
 */
export function Identity({ user }: { readonly user: SessionUser }) {
  return (
    <>
      <SafeText text={user.email} /> ({user.roles.join(', ')})
    </>
  );
}
