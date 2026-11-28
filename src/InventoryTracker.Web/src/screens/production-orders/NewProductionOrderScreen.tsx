import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * New production order (US-41): design 16.6, at `/production-orders/new`. A placeholder until T-052 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-052 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function NewProductionOrderScreen() {
  return <PlaceholderScreen task="T-052" />;
}
