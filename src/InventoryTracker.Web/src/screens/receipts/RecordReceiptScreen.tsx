import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Record a receipt (US-39): design 16.4, at `/receipts/new`. A placeholder until T-047 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-047 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function RecordReceiptScreen() {
  return <PlaceholderScreen task="T-047" />;
}
