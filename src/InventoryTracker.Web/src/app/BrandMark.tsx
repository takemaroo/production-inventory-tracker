// A Vite "asset import": importing an image file does not put the picture into the code. When the front end is built,
// Vite copies the file into the built assets folder under a name that carries a hash of its content
// (assets/symbol-small-<hash>.svg) and this import becomes that file's address, a plain string. So the logo is read
// straight from the brand kit in design/brand/, the one source of the logo (decision #296), and never copied by hand.
// The file is served from the product's own address like every other asset (img-src 'self', architecture 14; never a
// data: address, because vite.config.ts sets assetsInlineLimit to 0).
import symbolSmallAddress from '../../../../design/brand/symbol-small.svg';

/** The address of the small-size cut of the symbol, as built. Exported so the tests can check the mark uses it. */
export const brandMarkAddress = symbolSmallAddress;

/**
 * The product's symbol (the "Half-lap" disc, docs/brand.md section 7) at 20 px, shown beside the product name in the
 * header (design 12.2) and on the sign-in screen (design 16.1). It replaces the earlier mark drawn with CSS gradients,
 * which design 17.1 forbids (decisions #278, #283, #296).
 *
 * - **The small-size cut.** Brand 7.5: from 16 to 31 px always `symbol-small.svg`, whose wider gap stays open at
 *   small sizes. Green on the white header and card, as brand 4.5 and decision #291 ask.
 * - **Decorative, so `alt=""`.** The name next to it is live text and already says "Production & Inventory Tracker"
 *   (in the header it is the link's name). An empty alt tells a screen reader to skip the picture, so the name is not
 *   read twice.
 * - **Size.** The stylesheet's `.mark` rule sets 20 by 20 px. The `width` and `height` attributes say the same, so the
 *   browser keeps the space before the file has loaded. They are attributes, not an inline style, so the strict
 *   `style-src 'self'` policy is not involved (AC-37.5).
 */
export function BrandMark() {
  return <img className="mark" src={brandMarkAddress} alt="" width={20} height={20} />;
}
