import { describe, expect, it } from 'vitest';
// "?raw" gives the stylesheet's text. vite.config.ts lets Vitest read CSS this way (decision #261 b).
import stylesheet from './app.css?raw';

// The simulated test page (jsdom) applies no stylesheet and has no width, so what each layout shows and hides cannot be
// seen in a component test. These tests read the rules that decide it instead; the screenshots in Edge show the result.

/** Where each block that starts with `opening` (for example "@media (max-width: 1023px) {") begins and ends. */
function blockRanges(opening: string): { readonly from: number; readonly to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  let from = stylesheet.indexOf(opening);
  while (from !== -1) {
    // Count braces from the block's own "{" to the "}" that closes it.
    let depth = 0;
    let to = from + opening.length - 1;
    for (; to < stylesheet.length; to += 1) {
      if (stylesheet[to] === '{') {
        depth += 1;
      } else if (stylesheet[to] === '}') {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
    }
    ranges.push({ from, to: to + 1 });
    from = stylesheet.indexOf(opening, to);
  }
  return ranges;
}

/** The text inside every block that starts with `opening`, joined. */
function blocks(opening: string): string {
  return blockRanges(opening)
    .map(({ from, to }) => stylesheet.slice(from + opening.length, to - 1))
    .join(' ');
}

/** The stylesheet without those blocks: the rules that hold whatever the width. */
function outside(opening: string): string {
  let text = '';
  let at = 0;
  for (const { from, to } of blockRanges(opening)) {
    text += stylesheet.slice(at, from);
    at = to;
  }
  return text + stylesheet.slice(at);
}

const tablet = blocks('@media (max-width: 1023px) {');

describe('decision #196: below 1024 px the identity, Change password and Sign out move into the menu panel', () => {
  // #196, design 12.2: the header hides them below 1024 px, and the panel's top section shows there.
  it('hides them in the header and shows the panel top below 1024 px', () => {
    expect(tablet).toContain('.header .who, .header .hdr-only { display: none; }');
    expect(tablet).toContain('.sidebar__phone { display: grid;');
    expect(tablet).toContain('.header .menu-btn { display: inline-flex;');
  });

  // Design 12.2: at 1024 px and wider there is no Menu button and no panel top; the header has them instead.
  it('shows them in the header at 1024 px and wider', () => {
    const everyWidth = outside('@media (max-width: 1023px) {');
    expect(everyWidth).toContain('.header .menu-btn { display: none; }');
    expect(everyWidth).toContain('.sidebar__phone { display: none; }');
  });
});

describe('design 13: the menu panel', () => {
  // T-042: the app opens the panel with the class is-open, not the mockup's :target link.
  it('opens with the is-open class, over the whole screen, scrolling', () => {
    expect(tablet).toContain('.sidebar.is-open { display: block;');
    expect(tablet).toMatch(/\.sidebar \{ display: none; position: fixed; inset: 0;[^}]*overflow-y: auto;/);
    expect(stylesheet).not.toContain('.sidebar:target');
  });

  // Design 13 and 17.4: 200 ms in with a 6 px drop, 120 ms out, nothing under reduced motion.
  it('appears in 200 ms with a 6 px drop and stops moving under reduced motion', () => {
    expect(tablet).toContain('transition-duration: var(--m-panel)');
    expect(tablet).toContain('@starting-style { .sidebar.is-open { opacity: 0; transform: translateY(-6px); } }');
    expect(blocks('@media (prefers-reduced-motion: reduce) {')).toContain('.sidebar { transition: none; }');
  });
});

describe('design 13.1 and decision #331: a menu group label is a section divider, not an entry', () => {
  // Design 13.1: a rule above every label, the arrow pointer, no hover or focus look of its own, the same treatment in
  // the panel below 1024 px, and no rule on a label that is the first thing in the menu.
  it('draws a rule above every label at every width and gives it nothing to hover', () => {
    expect(stylesheet).toMatch(/\.nav-group \{[^}]*border-top: 1px solid var\(--line\);[^}]*cursor: default;/);
    expect(stylesheet).not.toMatch(/\.nav-group:(hover|focus|active)/);
    expect(tablet).not.toContain('.nav-group');
    expect(stylesheet).toContain('.sidebar__phone + .nav-group { margin-top: 0; padding-top: 0; border-top: 0; }');
  });
});

describe('design 17.5 and 20.2: the lead cell of a table row', () => {
  // T-043, design 17.5 ("the lead cell bold") and 20.2 (on a phone, the bold first line of the block): bold at every
  // width, also when it is not a link (Stock's item name).
  it('is bold at every width', () => {
    const phone = blocks('@media (max-width: 639px) {');
    expect(outside('@media (max-width: 639px) {')).toContain('td.lead { font-weight: 600; }');
    expect(phone).not.toMatch(/td\.lead[^{]*\{[^}]*font-weight/);
  });
});

describe('F-15: a wide table scrolls inside its own frame, never the page', () => {
  // F-15, decision #276 (found by e2e/thin-slice.spec.ts): the frame is the containing block of the hidden "none" text
  // (the `vh` class, position: absolute) inside its cells, so that text scrolls with the table instead of widening the
  // page. At every width, so the rule is outside the media blocks.
  it('makes the table frame positioned at every width, and keeps it scrolling', () => {
    const everyWidth = outside('@media (max-width: 1023px) {');
    expect(everyWidth).toMatch(/\.table-wrap \{ position: relative;[^}]*overflow-x: auto; \}/);
    expect(stylesheet).toContain('.vh { position: absolute !important;');
  });
});

describe('decision #336 (design 20.2, 20.6): a long-text column in a scrolling table', () => {
  const phone = blocks('@media (max-width: 639px) {');
  const textCell = '.table-wrap td.wide:not(:empty):not(:has(input, button))::after';

  // Design 20.6, Notifications at 768 px: "message wraps; table scrolls if needed". API text may wrap anywhere, so
  // without a floor the Message column was squeezed to about 50 px and broke mid-word (T-059, seen in Edge). At every
  // width outside the phone layout a text cell keeps 200 px, so the table scrolls in its frame instead. The floor is an
  // empty block (a strut), not min-width on the cell, which the table layout would treat as a set width and so take
  // the spare width from the message at 1280 px.
  // T-059 review: an empty wide cell (a read row's Mark read cell) gets no strut, or the Mark read column took 200 px
  // from Message at 1280 px on every list with a read row.
  it('keeps a text cell at least 200 px wide in the table with a strut, and leaves empty cells and cells with a control alone', () => {
    expect(outside('@media (max-width: 1023px) {')).toContain(`${textCell} { content: ""; display: block; width: 200px; }`);
    expect(stylesheet).not.toMatch(/td\.wide[^{]*\{[^}]*min-width/);
  });

  // Design 20.2: on a phone each row is a block the screen's width, so the floor is lifted there (a later rule with
  // the same selector wins).
  it('lifts the floor in the phone blocks', () => {
    expect(phone).toContain(`${textCell} { content: none; }`);
    expect(stylesheet.lastIndexOf(`${textCell} { content: none; }`)).toBeGreaterThan(stylesheet.indexOf(`${textCell} { content: "";`));
  });
});

describe('decision #336 (design 20.6): Mark read is full width on a phone', () => {
  // Design 20.6, Notifications at 360 px: "Mark read full width". Only a button that is a full-width cell's whole
  // content; a line table's Remove (a number cell) keeps its own width at the end of its block (design 20.3).
  it('fills a full-width cell with its button below 640 px only', () => {
    expect(blocks('@media (max-width: 639px) {')).toContain('.stack td.wide > .btn { width: 100%; }');
    expect(outside('@media (max-width: 639px) {')).not.toContain('td.wide > .btn');
    expect(stylesheet).not.toMatch(/td\.n[^{]*\.btn[^{]*\{[^}]*width: 100%/);
  });
});

describe('PRD section 18 (axe scrollable-region-focusable): the picker list scrolls in its listbox', () => {
  // PRD section 18, decision #314 (found by the T-047 browser check and e2e/receipts.spec.ts): axe reports a scrolling
  // element with nothing in it that takes focus as "scrollable-region-focusable" (serious), unless it is a listbox a
  // combobox controls. So the wrapper (.picker__list) must not scroll or cap its height, and the listbox does both, at
  // every width.
  it('lets the listbox scroll, and not the wrapper around it', () => {
    const wrapper = /\.picker__list \{([^}]*)\}/.exec(stylesheet)?.[1] ?? '';
    expect(wrapper).toContain('position: absolute;');
    expect(wrapper).not.toMatch(/overflow|max-height/);
    expect(stylesheet).toMatch(/\.picker__list \[role="listbox"\] \{ max-height: [^;]+; overflow-y: auto; \}/);
    expect(stylesheet.match(/\.picker__list[^{]*\{[^}]*overflow-y: auto/g)).toHaveLength(1);
  });

  // Design 17.5: "A list 280 px tall at most". The listbox's cap is 280 px less what the wrapper adds around it: two
  // 1 px borders, its 4 px top and bottom padding (--s-1), and the count line (18 px line height, --t-meta-lh, and its
  // 4 px padding above and below). The rules and the tokens they use are pinned, so a change to any of them shows.
  it('keeps the whole open list within 280 px', () => {
    expect(stylesheet).toContain(
      '.picker__list [role="listbox"] { ' +
        'max-height: calc(280px - 2px - 2 * var(--s-1) - (var(--t-meta-lh) + 2 * var(--s-1)));',
    );
    expect(stylesheet).toMatch(/\.picker__list \{[^}]*border: 1px solid[^}]*padding: var\(--s-1\) 0; \}/);
    expect(stylesheet).toContain(
      '.picker__count { padding: var(--s-1) var(--s-3); font-size: var(--t-meta); line-height: var(--t-meta-lh);',
    );
    expect(stylesheet).toContain('--t-meta-lh: 18px;');
    expect(stylesheet).toContain('--s-1: 4px;');
    // With those values the sum is 280 - 2 - 2 x 4 - (18 + 2 x 4) = 244 px of options, about six 40 px options before
    // the list scrolls. The assertions above are the guards; this line is the arithmetic, for the reader.
  });
});

describe('design 12.9, 20.3: an open picker list in a line table is not clipped by the table frame (decision #323)', () => {
  const anchored = blocks('@supports (anchor-scope: --picker) {');

  // Decision #323: the frame scrolls sideways (overflow-x: auto), which makes it clip vertically too, so inside a frame
  // the list is placed against the window (position: fixed), anchored to its own picker (the name scoped to the
  // nearest picker, as every picker uses it), under the field, as wide as the field, flipped above when the window has
  // no room below. Seen working in Edge and Chrome by e2e/recipes.spec.ts.
  it('anchors the open list to its own picker, outside the frame, as wide as the field', () => {
    expect(anchored).toContain('.table-wrap .picker { anchor-name: --picker; anchor-scope: --picker; }');
    const list = /\.table-wrap \.picker__list \{([^}]*)\}/.exec(anchored)?.[1] ?? '';
    expect(list).toContain('position: fixed;');
    expect(list).toContain('position-anchor: --picker;');
    expect(list).toContain('top: anchor(bottom);');
    expect(list).toContain('left: anchor(left);');
    expect(list).toContain('right: auto;');
    expect(list).toContain('width: anchor-size(width);');
    expect(list).toContain('margin-top: var(--s-1);');
    expect(list).toContain('position-try-fallbacks: flip-block;');
  });

  // Only inside a table frame: a picker in a form field keeps the plain list under it (position: absolute), and the
  // frame itself keeps scrolling, so a wide table still scrolls inside its frame (F-15, decision #276).
  it('leaves pickers outside a table, and the frame itself, as they were', () => {
    // Comments explain the anchoring in words, so only the rules are searched.
    const rules = outside('@supports (anchor-scope: --picker) {').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).toMatch(/\n\.picker__list \{ position: absolute;/);
    expect(rules).not.toMatch(/anchor/);
    expect(rules).toMatch(/\.table-wrap \{ position: relative;[^}]*overflow-x: auto; \}/);
    expect(anchored).not.toMatch(/\.table-wrap \{|overflow/);
  });

  // A picker in a table cell has no field margin of its own; the row's padding spaces it.
  it('drops the field margin of a picker in a table cell', () => {
    expect(stylesheet).toContain('td > .field { margin-bottom: 0; }');
  });
});

describe('decision #335 (design 12.9, 16.14, 16.21): a picker in a filter bar', () => {
  const phone = blocks('@media (max-width: 639px) {');
  const everyWidth = outside('@media (max-width: 639px) {');

  // Found in the T-058 review: at 200 px the picker grew when a material was chosen (the input's default width plus
  // its suffix), shifting the bar, and names wrapped mid-word in its list. Design 12.9's 280 px as a minimum, and the
  // input's own width out of the field's content width, keep it still unless the suffix alone needs more. Never a
  // fixed width: design 12.8 forbids any width that could cut the id (the #335 review found a 50-character unit's
  // suffix drawn over Apply filters at a fixed 280 px). e2e/returns.spec.ts measures that case in Edge and Chrome.
  it('is at least 280 px from 640 px up, grows only for its suffix, and the other filter fields keep their own width', () => {
    expect(everyWidth).toContain('.filters .field:has(.picker) { min-width: 280px; }');
    // The input keeps six characters beside a long suffix, so it can still be clicked (found by e2e/returns.spec.ts).
    expect(everyWidth).toContain('.filters .picker__field input { width: 0; min-width: 6ch; }');
    expect(everyWidth).not.toMatch(/\.filters [^{]*\.picker[^{]*\{[^}]*(?<!min-)width: \d+px/);
    expect(everyWidth).toContain('.filters .field { margin: 0; min-width: 200px; }');
  });

  // Design 20.2: on a phone the bar stacks and every field is full width. The phone rule has the same specificity as
  // the 280 px minimum and comes later, so it wins; the phone's min-width reset of every field is unchanged.
  it('is full width in the stacked phone bar', () => {
    expect(phone).toContain('.filters { flex-direction: column; align-items: stretch; }');
    expect(phone).toContain('.filters .field { min-width: 0; }');
    expect(phone).toContain('.filters .field:has(.picker) { min-width: 0; }');
    expect(stylesheet.lastIndexOf('.filters .field:has(.picker) { min-width: 0; }')).toBeGreaterThan(
      stylesheet.indexOf('.filters .field:has(.picker) { min-width: 280px; }'),
    );
  });

  // Decision #335: the empty text ("Any material") is the --muted token, 6.4:1 on the --surface field (AA 4.5:1),
  // not the browser's own grey.
  it('draws the empty text in --muted', () => {
    expect(stylesheet).toContain('.picker__field input::placeholder { color: var(--muted); }');
    expect(stylesheet).toContain('--muted: #5b605c;');
  });
});

describe('decisions #278 and #296: the mark is the logo image, not a drawing in CSS', () => {
  // Design 17.1 and brand 4.4: "no gradients anywhere", the logo included. The old mark was three linear-gradient
  // lines on a green tile; the logo task removed it, and this keeps any gradient from coming back.
  it('uses no gradient anywhere', () => {
    expect(stylesheet).not.toMatch(/gradient\(/);
  });

  // Design 12.2, brand 7.5: the mark is 20 by 20 px and never shrinks beside a long name. It has no background or
  // corner of its own: the picture (src/app/BrandMark.tsx) is the whole mark.
  it('sizes the mark at 20 px with nothing drawn behind it', () => {
    expect(stylesheet).toContain('.mark { display: block; width: 20px; height: 20px; flex: none; }');
    const markRules = stylesheet.match(/\.mark\b[^{]*\{[^}]*\}/g) ?? [];
    expect(markRules).toHaveLength(1);
    expect(markRules.join(' ')).not.toMatch(/background|border-radius/);
  });
});

describe('design 12.5, 17.5, 20.5: the native <dialog> (T-046)', () => {
  const phone = blocks('@media (max-width: 639px) {');
  const everyWidth = outside('@media (max-width: 639px) {');

  // T-046: a <dialog> brings the browser's own border, padding, colour and maximum width; the reset leaves only the
  // design's look, keeping 16 px free around the box (the mockup's backdrop padding). The ".dialog" display: flex
  // would beat the browser's rule that hides a closed dialog, so that rule is repeated.
  it('resets the browser look of a <dialog> and keeps a closed one hidden', () => {
    expect(everyWidth).toContain('dialog.dialog { padding: 0; border: 0; color: var(--ink); max-width: calc(100% - 2 * var(--s-4)); }');
    expect(everyWidth).toContain('dialog.dialog:not([open]) { display: none; }');
  });

  // Design 17.5: "A dark ground (45% ink) covers the page", now the dialog's own ::backdrop; the mockup's .backdrop
  // element and its :target opening are gone.
  it('covers the page with the 45% ink ground through ::backdrop', () => {
    expect(everyWidth).toContain('dialog.dialog::backdrop { background: rgba(28, 31, 29, .45); }');
    // Comments may still name them, so only the rules are searched.
    const rules = stylesheet.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).not.toMatch(/\.backdrop|:target/);
  });

  // Design 17.4: the dialog fades in with a 6 px drop in 200 ms, and does not move under reduced motion (design 19 says
  // so for the idle warning in particular).
  it('fades in with a 6 px drop, and not under reduced motion', () => {
    expect(everyWidth).toContain('dialog.dialog[open] { animation: dialog-in var(--m-panel) var(--ease); }');
    expect(stylesheet).toContain('@keyframes dialog-in { from { opacity: 0; transform: translateY(-6px); } }');
    expect(blocks('@media (prefers-reduced-motion: reduce) {')).toContain('dialog.dialog[open] { animation: none; }');
  });

  // Design 20.5: full screen on a phone; the idle warning stays a centred box 16 px from the screen edges (#218).
  it('fills a phone screen, except the compact warning', () => {
    expect(phone).toContain('.dialog { width: 100%; max-height: none; height: 100%; border-radius: 0; }');
    expect(phone).toContain('dialog.dialog { max-width: none; }');
    // Design 20.5: "the buttons stacked full width at the bottom" (the body takes the spare height; seen in Edge).
    expect(phone).toContain('.dialog__body { flex-grow: 1; }');
    expect(phone).toContain('.dialog--compact { height: auto; border-radius: var(--r-lg); }');
    // fit-content, not auto: an open modal dialog is pinned to every window edge, so auto would stretch it (found in
    // Edge by e2e/idle.spec.ts).
    expect(phone).toContain('dialog.dialog--compact { height: fit-content; max-width: calc(100% - 2 * var(--s-4)); }');
    // The compact rule comes after the full-screen one, so it wins (same specificity, later rule).
    expect(phone.indexOf('dialog.dialog--compact {')).toBeGreaterThan(phone.indexOf('dialog.dialog { max-width: none; }'));
  });

  // Design 19: the warning keeps a visible border in Windows high-contrast mode, where the shadow is removed.
  it('draws a real border in forced colours', () => {
    expect(blocks('@media (forced-colors: active) {')).toContain('dialog.dialog { border: 1px solid CanvasText; }');
  });
});

describe('design 17: the port of design/mockups/app.css', () => {
  // Design 17.1: the colour tokens, typed out from the design's table (the mockup itself is outside this project, so
  // the copy is compared with it byte by byte in the T-042 report instead).
  it.each([
    ['--ground', '#f6f5f1'],
    ['--surface', '#ffffff'],
    ['--surface-sunk', '#efede7'],
    ['--ink', '#1c1f1d'],
    ['--muted', '#5b605c'],
    ['--line', '#dedad1'],
    ['--line-strong', '#7a7f7a'],
    ['--action', '#1e6b52'],
    ['--action-hover', '#17553f'],
    ['--action-press', '#11402f'],
    ['--action-tint', '#e4f0ea'],
    ['--danger', '#a8322a'],
    ['--danger-hover', '#8c2721'],
    ['--danger-tint', '#fbeae7'],
    ['--waiting-ink', '#6b4a00'],
    ['--waiting-tint', '#fbf1d9'],
    ['--active-ink', '#1d4f86'],
    ['--active-tint', '#e3eefa'],
    ['--done-ink', '#1f5a3d'],
    ['--done-tint', '#e2f1e8'],
    ['--ended-ink', '#4a4d4a'],
    ['--ended-tint', '#ecebe7'],
  ])('%s is %s', (token, value) => {
    expect(stylesheet).toContain(`${token}: ${value};`);
  });

  // Design 17.3: the page gutter is 32 px, 24 from 640 to 1023, 16 below 640; controls 44 px and the title 20 px on a phone.
  it('changes the gutter, control height and title size at the breakpoints', () => {
    expect(stylesheet).toContain('@media (max-width: 1023px) { :root { --gutter: 24px; } }');
    expect(stylesheet).toContain('@media (max-width: 639px)  { :root { --gutter: 16px; --control-h: 44px; --t-title: 20px; --t-title-lh: 28px; } }');
  });

  // AC-37.8: the stylesheet loads nothing, not even from this site (the logo is an <img> in the page, not a CSS url()).
  it('loads no font, image or other stylesheet', () => {
    expect(stylesheet).not.toMatch(/url\(|@import|@font-face/);
  });
});
