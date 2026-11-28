import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Notifications (US-49): design 16.17, at `/notifications`. A placeholder until T-059 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-059 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function NotificationsScreen() {
  return <PlaceholderScreen task="T-059" />;
}
