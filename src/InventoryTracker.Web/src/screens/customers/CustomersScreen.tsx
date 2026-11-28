import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Customers, the list (US-50): design 16.18, at `/customers`. A placeholder until T-060 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-060 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function CustomersScreen() {
  return <PlaceholderScreen task="T-060" />;
}
