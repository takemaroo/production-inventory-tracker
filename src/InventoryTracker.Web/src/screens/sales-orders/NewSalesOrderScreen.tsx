import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * New sales order (US-52): design 16.22, at `/sales-orders/new`. A placeholder until T-062 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-062 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function NewSalesOrderScreen() {
  return <PlaceholderScreen task="T-062" />;
}
