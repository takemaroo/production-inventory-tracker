/**
 * The browser tab's title for every signed-in screen (design 12.2; PRD section 18: each screen has its own title;
 * architecture 17). T-042 owns titles; the text itself is built by `documentTitle` in ./documentTitle.ts.
 *
 * How it works. The route table (./routes.tsx) gives every address a title, for example "Order #12". The frame draws
 * that title for the screen as it opens ({@link TitledScreen}), so a placeholder, a loading screen or a refused one
 * always has one. A screen that only knows its real title once its record has loaded, such as a customer's
 * "Deli Norte (#4)", replaces it with {@link usePageTitle}. So the page never holds two `<title>` elements.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { documentTitle } from './documentTitle';

/** What a screen inside {@link TitledScreen} can read and change. */
interface PageTitleSlot {
  /** The route table's title for this address. */
  readonly defaultTitle: string;
  /** Replaces the title; null goes back to the route table's. */
  readonly setTitle: (title: string | null) => void;
}

// A React context, as in src/session/SessionContext.tsx: the frame puts the slot in, any screen below reads it. Outside
// a TitledScreen (the sign-in screen, which draws its own title) there is no slot, so usePageTitle does nothing.
const PageTitleContext = createContext<PageTitleSlot | null>(null);

/** The props of {@link TitledScreen}. */
export interface TitledScreenProps {
  /** The page title for this address, from the route table (design 12.1, 12.2). */
  readonly defaultTitle: string;
  readonly children: ReactNode;
}

/**
 * Draws the document title "{page title} - Production & Inventory Tracker" (with an en dash) for one screen, and lets
 * the screen inside replace the page title.
 *
 * React 19 moves a `<title>` element drawn anywhere into the page's `<head>`, where the browser reads it for the tab.
 * Its content is text, like everything else React draws, so a title holding a name from the API is safe (design 12.8).
 *
 * The frame gives this component a new `key` for each address (src/app/ScreenGate.tsx): React then treats it as a new
 * component, so a title a screen set never stays behind on the next screen.
 */
export function TitledScreen({ defaultTitle, children }: TitledScreenProps) {
  const [override, setTitle] = useState<string | null>(null);
  // useMemo keeps the same object between draws until `defaultTitle` changes (`setTitle` from useState never changes).
  // A context tells every reader to draw again whenever its value is a new object, so a fresh object on each draw would
  // redraw the whole screen each time the title changes.
  const slot = useMemo(() => ({ defaultTitle, setTitle }), [defaultTitle]);
  return (
    <PageTitleContext value={slot}>
      <title>{documentTitle(override ?? defaultTitle)}</title>
      {children}
    </PageTitleContext>
  );
}

/**
 * Design 12.2: a screen's own page title, for a title that depends on its record ("Deli Norte (#4)", "Unit kg (#1)",
 * the user's email) or on what happened ("Order not found", 16.34). Pass null while the title is not known yet; the
 * route table's title shows meanwhile. Text from the API must be plain text here, with its direction characters
 * shown as markers (`customerLabel`, `itemLabel` and `showDirectionCharacters` in src/format/, decision #260 d).
 *
 * `useEffect` runs after React has drawn the screen, so the new title is set as soon as the screen shows, and set again
 * whenever `title` changes. When the screen goes away, the title goes back to the route table's.
 */
export function usePageTitle(title: string | null): void {
  const slot = useContext(PageTitleContext);
  const setTitle = slot?.setTitle;
  useEffect(() => {
    if (setTitle === undefined) {
      return undefined;
    }
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
}

/** The route table's title for the screen being shown, for a heading that matches it (the placeholder screens). */
export function useDefaultPageTitle(): string | null {
  return useContext(PageTitleContext)?.defaultTitle ?? null;
}
