# Brand file: Production & Inventory Tracker

Status: written 2026-11-29 by `brand-designer`, from the PRD, the design specification and decisions #193 to #221 and #278 to #294. The logo is final: Half-lap, chosen by the owner in round 2 and refined (#294), in the colours of #290 and #291. The kit is in `design/brand/` and the usage rules are in section 7.5. Wiring it into the app is a `frontend-developer` task (#283).

## 1. About this file

This is the product's one brand file (decision #280). It says what the product is, who it is for, how it looks and how it speaks, so that any role can apply the brand without asking. The brand skills normally keep their notes in `.agents/brand-context.md`; in this repository that file is not used, and everything is here.

The brand **builds on the design system the owner already approved** (decision #281, design 17). It is not a rebrand. Every colour, size and type rule below is taken from `docs/02-design.md` section 17 and the shipped stylesheet `src/InventoryTracker.Web/src/styles/app.css`, which match `design/mockups/app.css` token for token. Where this file and the design specification ever disagree, the design specification wins for screens and the disagreement goes to the delivery manager.

Who decides: the owner. Who keeps this file: `brand-designer`. Who applies it: everyone, in particular `ux-designer`, `frontend-developer` and `technical-writer`.

## 2. The product and who it serves

| | |
|---|---|
| **Name** | Production & Inventory Tracker (a working name; a real brand name is on the Later list, decision #282) |
| **Category** | Production and inventory software for small manufacturers |
| **What it does, in one line** | Tracks raw materials from the warehouse through production to finished stock and customers' orders, and shows every place where what was planned, used and produced do not match, so less is wasted. |
| **Stage** | Version 1.2 (web front end) in build; runs on one computer (localhost) for now. The cloud step and, later, a hosted service with monthly plans are on the Later list (PRD 14, decision #246). |
| **Website** | None |

**Who it is for.** Small food manufacturers and similar small producers that turn bulk raw materials into packed products, for example 1 kg bags of shredded cheese made from cheese bought by the kilogram (PRD 1). The people at the screen are:

- the **warehouse worker**, the main user of the screens, who records deliveries, sends material to production and ships customers' orders several times a day, and "should not need to know what an HTTP request is" (PRD 14);
- the **production line worker**, who completes orders and asks for extra material;
- the **production and inventory manager**, who plans orders, approves extra material and investigates every difference;
- the **seller**, who keeps the customer list and takes orders.

They take turns at one shared Windows computer, come to a screen to do one task, and leave (design 11).

**The problem.** Today this is tracked by hand or in spreadsheets. Leftover material in production storage is forgotten or counted twice, differences are found late, waste goes unnoticed, and records name the wrong person because someone else typed them in (PRD 1 and 14).

**Their words** (as the product and its documents use them): stock, warehouse, production storage, receipt, send, leftover, return, production order, complementary order (extra material), recipe, output, usage, variance, tolerance, write-off, customer, sales order, ship.

**Positioning.** A plain, exact working tool for small producers, priced and sized for a small business rather than an enterprise system. The PRD names no competitors; the alternative it replaces is paper and spreadsheets.

**Mission (working draft, from PRD 1 and 15).** Let the people who do the work record each step themselves, so every gram of material is accounted for from delivery to shipment and waste is seen early.

**Values** (from the design rules in design 11 and the PRD):

- **The numbers decide.** The screen shows the figures the system returns and adds no verdict of its own (design 11 rule 1).
- **Words first.** Every state is said in words; colour only repeats them (design 11 rule 2).
- **One way to do each thing** (design 11 rule 3).
- **Accountability.** Every action is recorded under the name of the person who did it (PRD 14, AC-05.3).

**Goal for now.** Each of the four roles can do their daily tasks in a browser, signed in as themselves (PRD 15).

## 3. Brand adjectives

Five words, each taken from the documents. They guide every visual and written choice.

| Adjective | Where it comes from | What it means in practice |
|-----------|--------------------|---------------------------|
| **Calm** | "a calm, plain working tool" (design 11); motion that is "quiet, fast and only in answer to the user" (design 17.4) | Nothing flashes, loops or competes for attention. About 95% of the screen is neutral. |
| **Plain** | Design 11; sentence case, no capitals, no italics (design 17.2) | Simple shapes, ordinary words, no decoration that does not carry meaning. |
| **Exact** | Tables that line up, tabular figures, the figure you need next to the field you type into (design 11, 17.2) | Precise geometry and precise wording. Quantities always carry their unit. |
| **Accountable** | The audit trail (AC-05.3); "The API decides" (design 11) | Every state is named; nothing is hidden or guessed. |
| **Practical** | Built for warehouse and line staff at a shared computer (PRD 14) | Works at 16 px, on any screen, in one colour, without explanation. |

**Identity strategy, in one paragraph.** The identity should look like a well-made tool from a food plant, not a finance dashboard or a tech start-up: a warm paper-grey ground, near-black ink and a single pine green, plain system type, and a logo built from a few solid, exact shapes. It earns trust by being clear and consistent rather than by being loud. Every element must still work on a 16 px browser tab and in one colour, because the people using it are busy and the screens are shared.

## 4. Colour

The palette is the design system's (design 17.1). The interface is about 95% neutral; green marks what can be pressed and where focus is; the four status tints only repeat words that are always shown. **No violet, no pure black, no gradients.** The brand adds no new colour.

Contrast figures below were recalculated for this file with the WCAG 2 formula from the hex values (2026-11-29). WCAG AA needs 4.5:1 for normal text, 3:1 for large text and 3:1 for graphics such as a logo, an icon or a control border.

### 4.1 Neutrals

| Token | Hex | Used for | Contrast |
|-------|-----|----------|----------|
| `--ground` | `#f6f5f1` | page background (the warm off-white) | |
| `--surface` | `#ffffff` | header, menu, panels, tables, inputs, dialogs | |
| `--surface-sunk` | `#efede7` | table headings, row and secondary-button hover | |
| `--ink` | `#1c1f1d` | all text (near-black, never pure black) | 16.6:1 on surface, 15.2:1 on ground, 14.2:1 on surface-sunk |
| `--muted` | `#5b605c` | labels, hints, column headings, meta, footer | 6.4:1 on surface, 5.9:1 on ground, 5.5:1 on surface-sunk |
| `--line` | `#dedad1` | dividers, panel and table borders | decoration only (1.4:1); never the only edge of a control |
| `--line-strong` | `#7a7f7a` | input, checkbox and secondary-button borders | 4.1:1 on surface (needs 3:1) |

### 4.2 Action (the brand green)

| Token | Hex | Used for | Contrast |
|-------|-----|----------|----------|
| `--action` | `#1e6b52` | primary button, links, focus ring, current-menu bar; the brand colour | white on it 6.4:1; it on ground 5.9:1, on surface 6.4:1, on surface-sunk 5.5:1 |
| `--action-hover` | `#17553f` | primary hover | white on it 8.7:1 |
| `--action-press` | `#11402f` | primary press | white on it 11.7:1 |
| `--action-tint` | `#e4f0ea` | current menu entry, highlighted picker option | ink on it 14.2:1; action on it 5.5:1 |

### 4.3 Danger and status

| Token | Hex | Used for | Contrast |
|-------|-----|----------|----------|
| `--danger` | `#a8322a` | red confirm buttons, field error text and border | white on it 6.7:1; it on danger-tint 5.7:1 |
| `--danger-hover` | `#8c2721` | red button hover | |
| `--danger-tint` | `#fbeae7` | error message area, "Above tolerance" badge | |
| `--waiting-ink` on `--waiting-tint` | `#6b4a00` on `#fbf1d9` | Created, Pending, PendingApproval, Unread | 7.2:1 |
| `--active-ink` on `--active-tint` | `#1d4f86` on `#e3eefa` | InProduction, Approved; info messages | 7.1:1 |
| `--done-ink` on `--done-tint` | `#1f5a3d` on `#e2f1e8` | Completed, Shipped, Sent, Received, Active; confirmation banner | 6.95:1 (design 17.1 rounds it to 7.0:1) |
| `--ended-ink` on `--ended-tint` | `#4a4d4a` on `#ecebe7` | Cancelled, Rejected, Inactive, Read | 7.2:1 |

### 4.4 Colour rules

- **Green means "you can press this"** on screens. Do not use it for decoration, headings or status. **The one exception is the logo symbol**, which is green wherever it appears, including where it is not a link (sign-in screen, `README.md`): it is the brand colour there, not a sign that something can be pressed (decision #291).
- **Status colours never appear without their words**, and they are never used for the brand or the logo.
- **Red is only for danger**: destructive confirm buttons and errors.
- **No gradients anywhere** (design 17.1), including the logo and icons. The header mark shipped today is drawn with `linear-gradient` fills; the chosen logo replaces it in a front-end task (decision #278).
- **One light theme only** (decision #194).

### 4.5 Logo colours (decided: decisions #290 and #291)

The logo uses at most two colours, both existing tokens: the symbol in `--action` green and the name in `--ink`.

| Version | Symbol | Name (wordmark) | On | Contrast |
|---------|--------|-----------------|----|----------|
| Main | `--action` `#1e6b52` | `--ink` `#1c1f1d` | `--surface` or `--ground` | symbol 6.4:1 and 5.9:1; name 16.6:1 and 15.2:1 |
| One colour | `--ink` | `--ink` | any light ground | 15.2:1 or more |
| Reversed | `--surface` `#ffffff` | `--surface` | `--ink` or `--action` | 16.6:1 on ink, 6.4:1 on action |
| Favicon | `--action` on a white disc | (none) | any browser tab, light or dark | 6.4:1 inside its own white disc |

**Do not put the green logo on a dark ground:** `--action` on `--ink` is only 2.6:1, below the 3:1 a graphic needs. On dark grounds use the reversed (white) version.

## 5. Type

One family: the computer's own interface font, nothing downloaded (AC-37.8, decision #195). The stack is `"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`; on Windows 11 that is Segoe UI Variable. The monospace `"Cascadia Mono", Consolas, ui-monospace, monospace` is used only for the hidden-direction-character marker.

| Token | Size / line height | Weight | Used for |
|-------|-------------------|--------|----------|
| `--t-title` | 24 / 32 (20 / 28 below 640 px) | 600 | page title |
| `--t-h2` | 18 / 26 | 600 | section headings, dialog titles |
| `--t-body` | 16 / 24 | 400 | running text, input text |
| `--t-table` | 15 / 22 | 400; 600 for labels and buttons | tables, menu, labels, buttons, messages |
| `--t-meta` | 13 / 18 | 600 (hints 400) | column headings, badges, footer |

Rules: sentence case everywhere; no capitals-only labels, no letter spacing, no italics; nothing smaller than 13 px; lines of running text stop at about 62 characters; quantities, times and ids use tabular figures so columns line up.

**The product name in the app** (header and sign-in) is live text in this font at weight 600, not an image, so it stays readable to screen readers and can be hidden visually below 640 px (decision #220).

**The name inside logo files** (lockups for `README.md` and other static uses) is drawn as shapes, not typed text, because a logo file must not depend on fonts installed on the viewer's machine and the app's security policy forbids loading fonts. The concept lockups use letters constructed for this product: a plain geometric sans at about semibold weight, with square i-dots that echo the symbol. No commercial font was copied or outlined, so there is no font licence to clear. The final letter shapes are settled in the kit.

## 6. Voice and tone

### 6.1 How the product sounds

The product talks like a careful colleague at the next workstation: it says what happened, in the words the staff already use, and what to do next, then gets out of the way. It never sells, jokes or apologises at length, because the people reading it are in the middle of a task at a shared computer. Every message is a plain statement with the exact figures and names in it, so it can be checked against the shelf. The copy in design 18 is the model; this section describes it so new text matches.

**Voice in one sentence:** Production & Inventory Tracker sounds like a reliable shift lead: plain, exact and calm.

### 6.2 Tone

| Dimension | Where the product sits | Example from the product |
|-----------|-----------------------|--------------------------|
| Formal / casual | In the middle: polite, everyday words, no slang | "Enter a number such as 995 or 995.5." |
| Calm / energetic | Calm, always; even errors are level | "Nothing was changed." |
| Serious / witty | Serious; no humour | "This cannot be undone." |
| Expert / accessible | Accessible, but uses the trade's own terms exactly | "These quantities leave the Warehouse for production storage." |
| Distant / warm | Respectful and direct; addresses the person as "you" only when they must act | "Anything typed and not yet saved is lost when you are signed out." |

### 6.3 Voice qualities

**Plain.** Short sentences and common words; a term of the trade only where it is the right word.
- Do: "Cannot reach the API. Check that it is running, then try again."
- Don't: "A network error occurred while attempting to establish a connection."

**Exact.** Name the record, the quantity and the unit; never round away a figure or an id.
- Do: "Received 25 kg of Cheddar block."
- Don't: "Receipt saved successfully."

**Says what happened, then what to do.** One statement of fact, then one instruction if one is needed.
- Do: "Password set. Tell the user to sign in with it and change it."
- Don't: "Done!"

**Words over colour.** Every state is a word, and the status words are the system's own names, never reworded (decision #193).
- Do: "Order #12 is now InProduction."
- Don't: a green tick with no words, or "Order #12 is in progress."

**Honest about consequences.** Say plainly when something cannot be undone or what will change.
- Do: "A rejected request can never be sent. This cannot be undone."
- Don't: "Are you sure?"

**No blame, no drama.** Describe the problem, not the person.
- Do: "The new passwords do not match."
- Don't: "Oops! You typed the passwords wrong."

### 6.4 Writing rules

- **Sentence case** for everything: titles, buttons, labels, menu entries.
- **Buttons are a verb and an object:** "Send materials", "Cancel sales order", "Add customer". The button that backs out of a dialog is always "Go back", never "Cancel" (decision #198).
- **Sentences end with a full stop.** No exclamation marks. An ellipsis only at the end of a loading line, as design 18.1 writes it: the single ellipsis character (U+2026), not three full stops.
- **Errors start with "Error:"** under a field, and refusals keep the system's own message word for word.
- **Numbers as numerals,** always with their unit ("995.5 kg", "2.00%"); "-" for a value that is not known.
- **Contractions are rare.** The product writes "cannot" and "do not"; the one exception is the owner's own idle-warning title, "You'll be signed out in 1 minute."
- **Active voice** for what the person did or must do; passive is fine for what the system recorded ("Password changed.").
- **Labels are nouns** saying what goes in; "(optional)" follows optional ones. A placeholder is never a label.
- **English only** in version 1.2 (PRD 16).

### 6.5 Words

**Words we use:** stock, Warehouse, production storage, receipt, send, leftover, return, production order, complementary order, recipe, output, usage, variance, tolerance, write-off, customer, sales order, ship, the status names (Created, InProduction, PendingApproval, Approved, Completed, Shipped, Cancelled and the rest), "Go back", "This cannot be undone."

**Words we avoid:** hype ("powerful", "seamless", "revolutionary", "smart", "world-class"); filler ("simply", "just", "easily", "please note"); chatty openers ("Oops", "Uh-oh", "Hooray", "Awesome"); vague verbs ("process", "handle", "manage" where a precise verb exists); "successfully" (a confirmation already says it worked); "user error"; reworded statuses ("in progress" for InProduction); "Cancel" as the name of a back-out button.

### 6.6 By place

| Place | Tone | Example |
|-------|------|---------|
| Screens: confirmations | One fact, with the record and figure | "Sales order #4 is now Shipped." |
| Screens: errors and checks | Level, specific, with the fix | "Enter the leftover for Cheddar block (0 if none)." |
| Screens: empty states | What is missing and who adds it | "No items yet. A Manager adds them." |
| Dialogs | The question names the action and the record; the body says the consequence | "Cancel order #12 for 400 Bag of Shredded cheese 1 kg bag?" |
| `README.md` and guides | Plain, second person, step by step; same terms as the screens | "Sign in with the email and password your Manager gave you." |

### 6.7 Before and after

| Before (off brand) | After (on brand) | Why |
|--------------------|------------------|-----|
| "Whoops! Something went wrong. Please try again later." | "Cannot reach the API. Check that it is running, then try again." | Says what failed and what to do. |
| "Your order has been successfully processed!" | "Order #12 is now Completed." | Names the record and the status word. |
| "Are you sure you want to do this?" | "Send materials for order #12? These quantities leave the Warehouse for production storage. This cannot be undone." | States the action, the effect and the consequence. |
| "Invalid input." | "Enter a number such as 995 or 995.5." | Shows the expected form. |
| "Unlock powerful insights into your inventory." | "See stock in the Warehouse and in production storage." | Plain description instead of hype. |

## 7. Logo

### 7.1 What is decided

- The logo is a **symbol that stands on its own**, plus lockups with the current name, "Production & Inventory Tracker". If the name changes, only the lockups change; the symbol stays (decision #282). For that reason the symbol is not built from the current name's letters.
- It appears in the **app header**, as the **browser-tab icon (favicon)**, on the **sign-in screen** and at the **top of `README.md`**, all from files the product hosts itself (decision #283). `frontend-developer` wires it in, reviewed by `code-reviewer`.
- **Files the browser loads must be plain and self-contained** (architecture 14, design 17.1): SVG made of paths only, no text elements, no scripts, no `foreignObject`, no external references (fonts, images, links), no embedded images, no gradients, and one or two colours from the tokens in section 4.
- It must stay **recognisable at 16 px and in one colour**, and every colour pairing must meet WCAG AA (section 4.5).
- **Colours:** the symbol in `--action` green `#1e6b52`, the name in `--ink`; the white reversed version on dark grounds; the symbol stays green where it is not a link (decisions #290, #291).

### 7.2 Concepts, round 1 (closed)

Files: `design/brand/concepts/` (`concepts-round-1.png` and `concept-a/b/c-*.svg`), kept for the record. Drawn in black only and tested at 16, 32 and 64 px, in one colour and reversed.

| Concept | Idea | Outcome |
|---------|------|---------|
| **A, Kept piece** | A solid block with its top-right corner lifted out and kept beside it: leftover is kept and counted, never lost. | Chosen by the owner (#289), then **dropped** (#293): the WIPO knockout search found a live mark of the same shape in the same market (production-planning software) and a near-identical United States registration, and "square with a cut-out corner plus a small square" turned out to be a crowded family. Details are in decision #293, not here, because they concern other companies' marks. |
| **B, Adds up** | An equals sign whose lower bar splits in two: planned = used + leftover, in a rounded tile. | Not chosen. Rounded tiles with white bars look like common "card" and "list" interface icons. |
| **C, Measured out** | A hopper feeding a pack: bulk raw material in, a measured product out. | Not chosen. |

### 7.3 Concepts, round 2 (closed: F chosen, #294)

Files: `design/brand/concepts/` (`concepts-round-2.png` is the overview sheet; `concept-d/e/f-symbol.svg` and `concept-d/e/f-lockup.svg`). The brief for this round: nothing from the "block with a cut corner plus a separate small square" family, nothing close to round 1's A, B or C, and none of the category clichés in section 10. Drawn in black only and tested at 16, 32 and 64 px, in one colour, reversed on `--ink` and reversed on `--action`.

| Concept | Idea | Strength | Honest risk |
|---------|------|----------|-------------|
| **D, Struck measure** | A bowl filled and struck level with a straightedge that overhangs the rim. "Struck measure" is the old grain-trade term for a measure levelled off rather than heaped: exact, not "about". | The most food-relevant; says "measured exactly" without drawing a product. | Wide and short, so at 16 px it is only about 9 px tall; some may see a ceiling lamp or a lidded bowl. |
| **E, Plumb line** | A plumb bob hanging still on its line: it shows what is true, without guesswork. | A strong, calm silhouette that reads at every size. | Pointing down, the bob shares the outline of a map pin, a location-tracking cliché; it says "exact" but not "food" or "stock". |
| **F, Half-lap** (recommended; **chosen**, #294) | A disc cut by a gap with a single step, like a carpenter's half-lap joint, so the two halves fit together only one way: plan and actual agree; the Warehouse and production storage hold one stock. | The clearest at 16 px; the simplest and most abstract, so the easiest to own; a full circle sits well in the header, the browser tab and the README. | It may be read as a letter (S or Z) in a disc, and split-disc marks exist (see the comparison below). |

**Library distinction check** (the skill's library of 1,432 logos, searched by geometry, technique and subject; a design check, not a trademark search):

- **D:** searched circle geometry with negative space, and the subjects arc, half circle, bowl, cup, dome, lamp, hat and bell. Nearest: a mark with a curved arc floating over a full disc, and one with a vertical half-disc beside a bar. D differs: a straight bar that overhangs a downward half-bowl, read as a levelled measure.
- **E:** searched the subjects drop, teardrop, pin, map pin, needle, onion and balloon. Nearest: two map-pin marks (a pin with a round hole; a pin-shaped blob with a star) and three upward water drops. E differs in being solid with no hole, hanging from a line, with a 90-degree point, but it is the closest of the three to an existing family (map pins).
- **F:** searched circle geometry with negative space (about 80 marks), mirror symmetry, and the subjects split, step, zigzag, S curve and yin. Nearest: a disc split by a pulse line, a disc split by an S curve, a ring split by a diagonal, and letters cut into discs (G, Z, 7). F differs: one right-angled step that cuts the disc into two equal, solid halves, with no letter and no curve.

**Logo history, in one place.**

| Date | Decision | What happened |
|------|----------|---------------|
| 2026-11-29 | #278 to #284 | The product gets a logo and this brand file; three concepts first, then a knockout search, then the kit. |
| 2026-11-29 | #289 to #291 | Round 1: A "Kept piece" chosen; symbol green, name ink; the logo is green even where it is not a link. |
| 2026-11-29 | #292, #293 | A dropped after the WIPO knockout search (section 7.2); a fresh round 2 is drawn. |
| 2026-11-29 | #294 | Round 2: F "Half-lap" chosen. The owner's WIPO image search (classes 9 and 42) found one near-identical mark: a cancelled 1996 United States registration in environmental consulting, a black disc whose white bar runs from the left edge to just right of centre in the upper half, steps down and runs to the right edge. F was refined to be clearly its own (section 7.4), and the kit was built. |

### 7.4 The logo

**The symbol.** A solid disc cut by a white gap that comes in low from the left edge, rises in one long vertical step through the exact centre, and goes out high at the right edge. The two pieces are the same shape turned half a turn: plan and actual are the same, and they fit together only one way, like a carpenter's half-lap joint. The Warehouse and production storage hold one stock.

**Construction** (on its 256-unit canvas): disc diameter 224, centred, with 16 units of margin; the gap is 20 wide; its left run is centred 32 below the disc's centre and its right run 32 above (64 apart), so the vertical part of the gap is 84 long (a little over a third of the diameter) and sits exactly on the centre line. Corners are sharp: a cut, not a rounded tile. The **small-size cut** (`symbol-small.svg`) uses a 240 disc and a 32 gap with its runs 76 apart (a vertical part 108 long), so the cut stays open at 16 to 31 px. The **reversed (white) versions** open the gap by 2 units, because white on a dark ground looks heavier and would close the gap to the eye.

**How it differs from the cancelled 1996 mark** (#294): in that mark the bar starts in the upper half and steps down just right of centre. Here the cut starts in the lower half and steps up, the step is a long vertical exactly through the centre, and the two halves are identical shapes turned half a turn. Mirroring or rotating the symbol could bring it back towards that mark, which is one more reason never to flip it (section 7.5).

**The name in the lockups** is drawn from constructed letters (section 5): a plain geometric sans at about semibold weight, with square i-dots. In the app the name is live text in the system font (design 12.2); the lockup files are for static uses such as `README.md`. In the horizontal lockup the name's cap height is 46% of the disc's diameter and the gap between symbol and name is 34% of it. In the stacked lockup the name sits on two lines, "Production &" and "Inventory Tracker", the longer line twice the disc's width. If the product is renamed, only the name is redrawn; the symbol, sizes and spacing stay (#282).

**Files** (`design/brand/`; every SVG is paths only, with no text, gradients, styles, scripts or external references):

| File | What it is | Use it for |
|------|-----------|------------|
| `symbol.svg` | The symbol in `--action` green | The main symbol at 32 px and larger, on light grounds |
| `symbol-ink.svg` | The symbol in `--ink` | One-colour uses: black-and-white printing, embossing, a light ground where colour is not possible |
| `symbol-white.svg` | The symbol in white, gap opened by 2 units | Dark grounds: `--ink`, `--action`, a calm dark area of a photo |
| `symbol-small.svg`, `symbol-small-ink.svg`, `symbol-small-white.svg` | The small-size cut in the same three colours | Anywhere the symbol is 16 to 31 px, such as the app header (20 px) |
| `lockup-horizontal.svg` | Symbol in green, name in ink, on one line | `README.md`, documents, slides, light grounds |
| `lockup-horizontal-ink.svg`, `lockup-horizontal-white.svg` | The same in one colour, and in white for dark grounds | One-colour printing; dark grounds (for example GitHub's dark theme) |
| `lockup-stacked.svg`, `lockup-stacked-ink.svg`, `lockup-stacked-white.svg` | Symbol above, name on two lines | Square or narrow spaces |
| `web/favicon.ico` (16, 32, 48 px), `web/favicon.svg`, `web/favicon-16.png`, `web/favicon-32.png`, `web/favicon-48.png` | The browser-tab icon: the small cut in green on its own white disc, so it reads on light and dark tab strips | The browser tab only |
| `web/apple-touch-icon.png` (180), `web/icon-192.png`, `web/icon-512.png`, `web/maskable-512.png` | The small cut in white on a green tile | Home-screen and app icons, if ever needed. Installing the front end as an app is a PRD 16 non-goal, so no web app manifest is supplied |
| `web/head-snippet.html` | Reference `<link>` lines for the favicon | `frontend-developer`, when wiring the favicon (#283) |
| `brand-overview.png` | One sheet showing every version | Looking, not production use |

There is deliberately no pure-black version: the product uses no pure black (design 17.1); for one-colour work use the `-ink` files.

### 7.5 Usage rules

**Clear space.** Keep an empty margin of at least **one quarter of the disc's diameter** on every side of the symbol or a lockup (56 units on the 256 canvas; 5 px around a 20 px symbol; 8 px around a 32 px one). Nothing else (text, edges, other logos) goes inside it. The files already include 16 units of margin; the clear space is measured from the disc, not from the file's edge. In the app header the name is the one thing allowed closer: the design's 8 px gap between mark and name (design 12.2) is part of the header, not a lockup.

**Minimum sizes.**

| Version | Smallest | Notes |
|---------|----------|-------|
| Symbol | 16 px | 16 to 31 px: always `symbol-small*.svg`. 32 px and up: `symbol*.svg`. |
| Horizontal lockup | 24 px high | Below that the name is too small to read. In the app header, use the symbol with the name as live text instead (design 12.2). |
| Stacked lockup | 160 px wide | Below that the i-dots disappear. |
| Favicon | 16 px | Use only the `web/` files. |

**Colour.**

- **Green symbol only on light grounds:** `--surface` (6.4:1), `--ground` (5.9:1), `--surface-sunk` and `--action-tint` (5.5:1).
- **On dark grounds, the white version:** on `--ink` (16.6:1) or on `--action` (6.4:1). Never the green symbol on a dark ground: green on `--ink` is only 2.6:1, below the 3:1 a graphic needs.
- **One colour:** `--ink` on light grounds.
- **The name is always `--ink`** (or white in the reversed version), never green.
- The symbol is green wherever it appears, link or not (#291); it is the brand colour, not a sign that something can be pressed.
- Do not place the logo on status tints, on red, or on a busy photograph.

**Do not:**

- **flip, mirror or rotate the symbol.** The cut always rises from left to right. A flipped or rotated symbol is a different mark, and it moves towards the cancelled 1996 mark (section 7.4);
- stretch, squash or skew it, or change the gap, the step or the disc;
- recolour it outside the versions above, or add gradients, shadows, glows, outlines or 3D effects;
- put it in a tile, badge or circle other than the supplied favicon and app icons;
- use the favicon drawing (green on a white disc) anywhere but the browser tab;
- use the full symbol below 32 px (use the small cut), or a lockup below its minimum size;
- retype the name in a lockup file, change the name's letters, or move the name closer or further away than the supplied lockups (in the app, the name beside the symbol is live text set by design 12.2, which is fine);
- crowd it inside the clear space, or animate it.

### 7.6 Trademarks

The `logo-design` skill's comparison with its library of 1,432 logos is a design check, **not a legal trademark search**. It only shows that a concept does not resemble the logos in that library. A preliminary ("knockout") search of WIPO's Global Brand Database and the United States and European Union registers runs before the kit is built (decision #284); from round 2, each concept is knockout-searched before the owner sees it (decision #293). It is not a clearance search or a legal opinion either. Round 1 showed why it matters: the library check passed concept A, and the knockout search found a conflicting mark (section 7.2). For the chosen logo, the owner's WIPO image search found only a cancelled registration (#294); a cancelled registration does not rule out someone using a similar mark without registering it. Before the product is sold under this logo, a trademark professional should check it. The library's logos belong to their owners; none of them is copied, traced or stored in this repository.

## 8. Icons, images and illustration

The screens use words rather than pictures. The only graphics in the design are the logo, the message-area discs ("!" for errors, "i" for information, a tick for confirmations), the busy spinner and the status badges (design 17.5). This file adds none.

If icons are ever added, they follow the logo's spirit: solid, simple shapes built from circles and straight cuts, the interface's 4, 6 and 8 px radius family where a corner is rounded, one colour from the tokens, and always next to a word, never instead of one. Photographs and illustrations are not used. In particular, avoid stock photos of warehouses, smiling workers or dashboards.

## 9. Design principles

1. **The numbers decide.** Show what the system recorded; add no verdict, colour or judgement of our own.
2. **Words first.** A state, a warning or a result is always a word. Colour and shape only repeat it.
3. **Built to work small.** Every brand element must survive a 16 px browser tab, one colour, a shared monitor and a phone-width screen.
4. **Nothing extra.** If a shape, colour, word or movement carries no meaning, leave it out.

## 10. What to avoid

- Gradients, shadows on the logo, glows, textures or 3D effects.
- Any colour that is not a token in section 4; violet; pure black.
- Status colours used for decoration or for the brand.
- The green logo, or green text, on a dark ground (2.6:1 on `--ink`).
- Typed text inside logo files, and downloaded or bundled fonts.
- Category clichés: boxes and cubes, barcodes, shelving, rising bar charts, gears, circular arrows, wheat ears and leaves.
- Hype, jokes, exclamation marks, "Oops" and reworded status names in copy.
- Capitals-only labels, italics and letter spacing.
- Copying, tracing or imitating any other company's logo, including the ones in the skill's library.

## 11. Files

| What | Where |
|------|-------|
| This brand file | `docs/brand.md` |
| Design system (source of every token) | `docs/02-design.md` section 17; `src/InventoryTracker.Web/src/styles/app.css` |
| Copy | `docs/02-design.md` section 18 |
| Logo concepts, rounds 1 and 2 | `design/brand/concepts/` |
| Logo kit (final) | `design/brand/` (logos), `design/brand/web/` (favicon and icons), `design/brand/brand-overview.png` |
