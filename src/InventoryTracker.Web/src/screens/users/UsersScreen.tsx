import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Users, the list (US-59): design 16.30, at `/users`. A placeholder until T-064 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-064 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function UsersScreen() {
  return <PlaceholderScreen task="T-064" />;
}
