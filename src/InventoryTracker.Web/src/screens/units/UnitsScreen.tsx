import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Units, the list (US-56): design 16.24, at `/units`. A placeholder until T-048 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-048 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function UnitsScreen() {
  return <PlaceholderScreen task="T-048" />;
}
