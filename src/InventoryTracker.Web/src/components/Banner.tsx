/**
 * The confirmation banner, the product's "toast" (PRD F-4; design 12.5, 17.5, 18.5; decision #197; architecture 17
 * "the flash banner").
 *
 * After a successful change, a green banner with a tick says what happened ("Order #12 is now InProduction.") at the
 * top of the screen that now shows the record. It stays until it is closed, another change replaces it, or another
 * screen opens. It sits in the page flow, never floating, so it covers nothing at 360 px and never disappears before
 * it is read.
 *
 * **The flash.** Most changes are made on a form, which then opens the record's own screen (architecture 17:
 * `navigate(recordPath, { replace: true })`). The form hands the banner over first with {@link handFlashBanner}; the
 * record screen's {@link useBanner} takes it once and shows it. It waits in a module variable, in this page's memory
 * only, not in the browser's `history.state`: the browser keeps `history.state` across reloads, and the banner can
 * hold API text (a customer's name), which must not outlive the page (AC-34.5). A session end loads a new document,
 * which empties it with everything else (architecture 15).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { mainAreaId } from './LoadState';

/** Design 18.2: the banner's close button, as its accessible name (the button itself shows the multiplication sign). */
export const closeMessageText = 'Close message';

// The tick (U+2713) and the close sign (U+00D7), built from their code points so no editor or tool can change them.
const tick = String.fromCodePoint(0x2713);
const closeSign = String.fromCodePoint(0x00d7);

/** One banner. A new object for each change, so the same text shown again is a new message to announce. */
export interface BannerMessage {
  /** Tells banners apart: React draws a new box for each, which a screen reader announces again. */
  readonly id: number;
  /**
   * The design 18.5 sentence. A React node rather than a string, so API text inside it can be put in its own
   * `SafeText` or `NameWithId` (design 12.8: every piece of API text isolated), for example
   * `<>Received <Quantity value={...} unit={...} /> of <SafeText text={item} />.</>`.
   */
  readonly content: ReactNode;
}

// The flash waiting for the record screen: where it is to be shown, and what. Null when none is waiting.
let handed: { readonly path: string; readonly content: ReactNode } | null = null;
let lastBannerId = 0;

function newBanner(content: ReactNode): BannerMessage {
  lastBannerId += 1;
  return { id: lastBannerId, content };
}

/**
 * F-4, architecture 17: a form hands the confirmation to the screen it opens next, just before it navigates there.
 * `path` is that screen's path exactly as the form navigates to it, without a query, for example
 * `/production-orders/12`. A later hand-over replaces one not yet shown.
 */
export function handFlashBanner(path: string, content: ReactNode): void {
  handed = { path, content };
}

/**
 * Takes the waiting flash, if any. It is shown only by the screen at the path it was handed to; it is dropped either
 * way, so a confirmation never turns up later on another screen, and shows once.
 */
function takeFlashBanner(pathname: string): BannerMessage | null {
  const flash = handed;
  handed = null;
  return flash !== null && flash.path === pathname ? newBanner(flash.content) : null;
}

/** A screen's banner, from {@link useBanner}; give it to {@link BannerArea}. */
export interface BannerSlot {
  /** The banner shown now, or null. */
  readonly banner: BannerMessage | null;
  /** F-4: shows a confirmation for a change made on this screen itself (for example Mark read), replacing any other. */
  readonly show: (content: ReactNode) => void;
  /** Removes the banner (its close button). */
  readonly close: () => void;
}

/**
 * The banner of one screen. Each screen that can show a confirmation calls it once and draws a {@link BannerArea}.
 * When the screen opens, it takes a flash handed to this screen's path (see {@link handFlashBanner}).
 *
 * **The rule for screens.** Call `useBanner()` in the screen's own top component (the one the route table names),
 * unconditionally, before any early return: not inside a loaded branch, a child drawn only after the record arrives,
 * or a not-found branch. React runs hooks only for components it draws, so only then is the flash taken on the
 * screen's first draw, whatever its read does next (loading, failed, not found). A flash that is not taken at once
 * waits in memory. Then the next screen that calls `useBanner` drops it, or a later visit to its path shows it as
 * if it were new. The form's side of the rule: hand a flash only just before `navigate(path, { replace: true })` to
 * that same path (architecture 17), never for a screen it does not open at once.
 *
 * Why there is no stronger guard here (T-045 review): to drop a flash on any change of address, something must watch
 * every navigation, and the only place that sees every one is the frame (src/app/, closed to this task), or React
 * Router's private `history.state` fields. With the two rules above, the target screen takes the flash in the commit
 * that first draws it. The one way left to miss it is the frame drawing something else at that path (Not allowed, or
 * Not found for a malformed address). A form only opens a record its user may see, at an address it built itself, so
 * that does not happen in practice. The test "drops a flash that the next screen to ask was not handed"
 * (src/components/formToolkit.test.tsx) shows the drop.
 *
 * The banner is this screen's own state, so it goes when another screen opens (design 12.5): the frame draws every
 * address as a new screen (src/app/ScreenGate.tsx).
 */
export function useBanner(): BannerSlot {
  const { pathname } = useLocation();
  const [banner, setBanner] = useState<BannerMessage | null>(null);

  // The flash is taken in an effect, after the screen's first draw, for two reasons. The banner area's live region is
  // then already on the page, empty, when the banner is put into it, which is what makes a screen reader announce it
  // (see BannerArea). And React may draw a component more than once before it shows it (StrictMode does so on purpose
  // in development); an effect runs only for what was really put on the page. In StrictMode React also runs the
  // effect a second time; the flash is gone by then, so nothing changes.
  useEffect(() => {
    const flash = takeFlashBanner(pathname);
    if (flash !== null) {
      setBanner(flash);
    }
  }, [pathname]);

  return {
    banner,
    show: (content) => setBanner(newBanner(content)),
    close: () => setBanner(null),
  };
}

/** The props of {@link BannerArea}. */
export interface BannerAreaProps {
  readonly slot: BannerSlot;
}

/**
 * Design 12.5, 17.5: where the banner shows, at the top of the screen's content, under the title, in the message area's
 * place. Draw it from the screen's first draw on, even while nothing shows.
 *
 * **`role="status"` and live regions.** A screen reader normally reads only where focus is. A *live region* is an
 * element whose changes it reads out by itself; `role="status"` makes a polite one, read when the user pauses, without
 * moving focus, so the user keeps their place (design 19: banners are status messages). Screen readers announce what
 * is *added* to a live region that is already on the page, not a region that arrives with its text already inside it.
 * So the region here is always drawn, empty when there is no banner, and the banner box is put inside it.
 *
 * The close button (the multiplication sign U+00D7, named "Close message") removes the banner. Focus was on that
 * button, which disappears with it; focus then moves to the main area (the skip link's target), so the next Tab
 * continues in the content rather than at the top of the page (as decision #271 does after Try again).
 */
export function BannerArea({ slot }: BannerAreaProps) {
  const box = useRef<HTMLDivElement>(null);
  const { banner } = slot;

  function close() {
    if (box.current !== null && box.current.contains(document.activeElement)) {
      document.getElementById(mainAreaId)?.focus();
    }
    slot.close();
  }

  return (
    <div role="status">
      {banner !== null ? (
        // The key gives each banner its own box, so a new banner is added to the region (and announced) even when its
        // text is the same as the last one's.
        <div className="msg msg--success" key={banner.id} ref={box}>
          <span className="msg__icon" aria-hidden="true">
            {tick}
          </span>
          <div className="msg__body">
            <p>{banner.content}</p>
          </div>
          <button className="close" type="button" aria-label={closeMessageText} onClick={close}>
            {closeSign}
          </button>
        </div>
      ) : null}
    </div>
  );
}
