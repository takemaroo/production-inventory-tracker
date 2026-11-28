import { PlaceholderScreen } from '../../app/PlaceholderScreen';

/**
 * Edit recipe (US-58): design 16.29, at `/items/:id/recipe`. A placeholder until T-050 builds it (architecture 12).
 *
 * The route table (src/app/routes.tsx) imports this component by its file and export name, so T-050 keeps both and
 * replaces only what it draws. The frame has already checked the address and the user's roles before this is drawn
 * (src/app/ScreenGate.tsx), so the screen only loads and shows its data. It reads the checked value of its address
 * with `useRecordNumber('id')` (src/app/screenParams.tsx), never React Router's `useParams()`, which gives the address as typed
 * ("012" instead of "12").
 */
export function EditRecipeScreen() {
  return <PlaceholderScreen task="T-050" />;
}
