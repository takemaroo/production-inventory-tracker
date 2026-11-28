import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * User, the detail (US-59): design 16.32, at `/users/:id`. A placeholder until T-065 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-065 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data. It reads the checked value of its address
 * with `useScreenParams().id` (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed
 * ("012" instead of "12").
 */
export function UserScreen() {
  return <PlaceholderScreen task="T-065" />;
}
