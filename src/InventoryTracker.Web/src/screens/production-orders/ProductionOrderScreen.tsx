import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Production order, the detail (US-40, US-44): design 16.7, at `/production-orders/:number`. A placeholder until T-051 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-051 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data. It reads the checked value of its address
 * with `useRecordNumber()` (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed
 * ("012" instead of "12").
 */
export function ProductionOrderScreen() {
  return <PlaceholderScreen task="T-051" />;
}
