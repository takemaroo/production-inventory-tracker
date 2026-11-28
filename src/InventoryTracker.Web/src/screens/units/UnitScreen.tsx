import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Unit, the detail (US-56): design 16.25, at `/units/:id`. A placeholder until T-048 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-048 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data. It reads the checked value of its address
 * with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed
 * ("012" instead of "12").
 */
export function UnitScreen() {
  return <PlaceholderScreen task="T-048" />;
}
