import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Complementary orders, the list (US-46): design 16.11, at `/complementary-orders`. A placeholder until T-056 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-056 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function ComplementaryOrdersScreen() {
  return <PlaceholderScreen task="T-056" />;
}
