import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Change password (US-35): design 16.2, at `/change-password`. A placeholder until T-045 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-045 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function ChangePasswordScreen() {
  return <PlaceholderScreen task="T-045" />;
}
