/**
 * The checked values of the screen's address, for the screen itself (architecture 17, design 12.1).
 *
 * The screen gate (src/app/ScreenGate.tsx) checks every value in the address before the screen is drawn, and writes
 * a record number back as plain digits ("012" becomes "12"). Screens read the values here, never with React Router's
 * own `useParams()`, which gives the address exactly as typed ("012"). So a screen asks the API for the same record
 * its title names ("Order #12").
 */
import { createContext, useContext } from 'react';
import type { ScreenParams } from './routes';

// A React context, as in src/session/SessionContext.tsx: the gate puts the checked values in, the screen reads them.
// Outside a screen there are none.
const noParams: ScreenParams = {};

/** Filled by the screen gate only; screens read it through {@link useScreenParams} or {@link useRecordNumber}. */
export const ScreenParamsContext = createContext<ScreenParams>(noParams);

/**
 * The checked values of the address, by their name in the route table's path: on `/production-orders/:number`,
 * `useScreenParams().number` is "12" for both `/production-orders/12` and `/production-orders/012`. A user id is the
 * id as it came, already checked for its shape.
 */
export function useScreenParams(): ScreenParams {
  return useContext(ScreenParamsContext);
}

/**
 * A record number or id of the address as a number, ready for an API path: `useRecordNumber()` on
 * `/production-orders/:number`, `useRecordNumber('id')` on `/customers/:id`. The gate has already checked it is a whole
 * number from 1 to 2,147,483,647, so a missing value can only be a programming mistake (a name the path does not
 * have), and it fails loudly rather than asking the API for record 0.
 */
export function useRecordNumber(name = 'number'): number {
  const value = useScreenParams()[name];
  if (value === undefined) {
    throw new Error(`The screen's address has no value named "${name}".`);
  }
  return Number(value);
}
