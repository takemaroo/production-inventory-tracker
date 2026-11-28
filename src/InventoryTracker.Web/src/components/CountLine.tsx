/**
 * `CountLine`: how many records the list holds (design 12.6 item 3; F-6).
 */
import { formatDecimal } from '../format/numbers';

/** The words for one record and for several, for example "item" and "items", or "production order" and "production orders". */
export interface ListNouns {
  readonly singular: string;
  readonly plural: string;
}

/**
 * F-6, design 12.6: "132 production orders", "1 production order", from the API's `totalCount` (every record that
 * matches the filters, across all pages). The number has comma thousands like every other number on screen (F-7):
 * "1,250 items".
 */
export function countText(totalCount: number, nouns: ListNouns): string {
  return `${formatDecimal(totalCount, 0)} ${totalCount === 1 ? nouns.singular : nouns.plural}`;
}

/** The props of {@link CountLine}. */
export interface CountLineProps {
  readonly totalCount: number;
  readonly nouns: ListNouns;
}

/** Design 12.6: the count line above the table, in the mockups' `list-meta` style. */
export function CountLine({ totalCount, nouns }: CountLineProps) {
  return (
    <div className="list-meta">
      <p>{countText(totalCount, nouns)}</p>
    </div>
  );
}
