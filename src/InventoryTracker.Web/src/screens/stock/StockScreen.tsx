import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Stock, the home screen (US-38): design 16.3, at `/stock`. A placeholder until T-043 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-043 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function StockScreen() {
  return <PlaceholderScreen task="T-043" />;
}
