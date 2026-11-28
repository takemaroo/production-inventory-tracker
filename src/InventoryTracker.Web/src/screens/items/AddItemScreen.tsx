import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Add item (US-57): design 16.27, at `/items/new`. A placeholder until T-049 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-049 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data.
 */
export function AddItemScreen() {
  return <PlaceholderScreen task="T-049" />;
}
