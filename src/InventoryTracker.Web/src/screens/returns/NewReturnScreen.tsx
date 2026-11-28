import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * New return (US-48): design 16.15, at `/returns/new`. A placeholder until T-058 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-058 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function NewReturnScreen() {
  return <PlaceholderScreen task="T-058" />;
}
