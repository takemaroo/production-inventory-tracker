import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Request extra material (US-45): design 16.10, at `/production-orders/:number/request-material`. A placeholder until T-055 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-055 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data. It reads the checked value of its address
 * with `useRecordNumber()` (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed
 * ("012" instead of "12").
 */
export function RequestMaterialScreen() {
  return <PlaceholderScreen task="T-055" />;
}
