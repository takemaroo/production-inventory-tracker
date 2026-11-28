import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Sales orders, the list (US-51): design 16.21, at `/sales-orders`. A placeholder until T-061 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-061 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function SalesOrdersScreen() {
  return <PlaceholderScreen task="T-061" />;
}
