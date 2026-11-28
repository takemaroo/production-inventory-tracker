import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Production orders, the list (US-40): design 16.5, at `/production-orders`. A placeholder until T-051 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-051 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function ProductionOrdersScreen() {
  return <PlaceholderScreen task="T-051" />;
}
