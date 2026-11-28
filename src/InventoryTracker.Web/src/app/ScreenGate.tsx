import { useLocation } from 'react-router';
import { useSession } from '../session/SessionContext';
import { resolveAddress } from './access';
import { NotAllowedScreen, notAllowedTitle } from './NotAllowedScreen';
import { PageNotFoundScreen, pageNotFoundTitle } from './NotFoundScreen';
import { TitledScreen } from './pageTitle';
import { ScreenParamsContext } from './screenParams';

/**
 * Stands in front of every screen of the route table and decides what the address shows (architecture 17: the
 * parameter checks and `RequireRole`, in one place). It runs before the screen is drawn, so a refused screen never
 * sends a request for its data (AC-36.2, design 12.10):
 *
 * - a value that cannot be a record (`/production-orders/abc`, `/production-orders/0`, `/production-orders/2147483648`)
 *   shows 16.34 "Page not found";
 * - a screen none of the user's roles can open shows 16.33 "Not allowed";
 * - otherwise the screen, with the route table's page title (design 12.2) and the checked values of its address
 *   (`useScreenParams`, src/app/screenParams.tsx).
 *
 * It is drawn inside RequireSession and the frame (src/app/AppRoutes.tsx), so someone is always signed in here.
 */
export function ScreenGate() {
  // useLocation gives the address the router is showing. The query string plays no part: filters and pages are each
  // screen's own business (design 12.1), and it stays in the address untouched (AC-36.3).
  const location = useLocation();
  const user = useSession();
  const outcome = resolveAddress(location.pathname, user?.roles ?? []);

  // A new key for each address makes React start the title (and the screen below it) afresh, so nothing a screen set
  // or held stays behind when the next address shows the same kind of screen (order #12, then order #13).
  switch (outcome.kind) {
    case 'not-found':
      return (
        <TitledScreen key={location.pathname} defaultTitle={pageNotFoundTitle}>
          <PageNotFoundScreen />
        </TitledScreen>
      );
    case 'not-allowed':
      return (
        <TitledScreen key={location.pathname} defaultTitle={notAllowedTitle}>
          <NotAllowedScreen />
        </TitledScreen>
      );
    case 'screen': {
      const { Screen } = outcome.route;
      // The screen gets the checked values ("012" written back as "12") through useScreenParams
      // (src/app/screenParams.tsx), the same values its title is built from.
      return (
        <TitledScreen key={location.pathname} defaultTitle={outcome.route.title(outcome.params)}>
          <ScreenParamsContext value={outcome.params}>
            <Screen />
          </ScreenParamsContext>
        </TitledScreen>
      );
    }
  }
}
