import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Customer, the detail (US-50): design 16.19, at `/customers/:id`. A placeholder until T-060 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-060 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data. It reads the checked value of its address
 * with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed
 * ("012" instead of "12").
 */
export function CustomerScreen() {
  return <PlaceholderScreen task="T-060" />;
}
