[中文](CHANGELOG.md) | **English**

# Changelog

## 0.9.5 — 2026-12-02

Fixes for three reported issues: Summary skill visibility, the full-width `.st` prefix, and rolling skills with full-width names.

- The Summary skill reference now shows **all** skills by default, including dragged skills with no points invested (Library Use, Fast Talk, …); base skills use dimmed chips. A new toolbar toggle switches between "Invested only" and "Show all"
- `.st` import now accepts the full-width Chinese prefixes `。st` / `．st` as well as `.st`
- Fixed auto-linked skills whose names use full-width parentheses (e.g. `射击（手枪）`) not opening a roll when clicked:
  - Skill item names are normalized to the CoC7-parsable `Specialization (Skill)` format with ASCII parentheses
  - Skill-chip rolls pass the item uuid on 8.16 and the CoC-ID on 7.24 instead of relying on name parsing
  - `firearm` / `fighting` / `special` properties are filled from the CoCID
- Added a one-time GM migration that fixes existing weapons' full-width / missing combat-property skills and syncs the weapon skill names
- Tests: v13 20/20, v14 18/18; new assertions for the Summary default / invested-only toggle, full-width skill rolls and `。st` import

## 0.9.4 — 2026-12-02

Weapon skills are now linked automatically when a weapon is added to an Investigator / NPC / Creature sheet.

- Existing skills: match by the weapon's `system.skill.main/alternativ` id, name or CoC-ID, then write the skill id back to the weapon. On 7.24 the system only writes the id; the weapon's skill name is now synced to the actor's skill name as well
- Missing skills: create and link them from the CoC7 skills compendium (by CoC-ID or localized name). In Chinese games the cloned English skill name is localized (e.g. `Firearms (Handgun)` → `射击 (手枪)`) and `skillName` / `specialization` are updated
- Blank / custom weapons: the Summary, NPC Combat and Possessions "Add weapon" buttons, and any custom weapon without a skill reference, infer a default from the weapon name and melee / ranged properties (handgun, rifle/shotgun, machine gun, submachine gun, bow/crossbow, thrown, axe, spear, whip, sword, chainsaw, brawl, …); the notification notes that it can be changed on the weapon sheet
- The system's own weapon-skill linking runs first; this feature is a fallback / inference layer and never creates duplicate skills
- Tests: new `weapon-skill` case in `tools/compat` (fill / reuse / custom-weapon inference / blank-weapon default); v13 20/20, v14 18/18

## 0.9.3 — 2026-11-23

`.st` import now mirrors the SealDice `sealdice-core` `coc7.yaml` parser and alias table.

- Aliases: use the SealDice CoC7 template's `attrs.defaults` / `alias` directly (STR/力量, Computer/计算机/计算机使用, Drive Auto/汽车/驾驶, Handgun/手枪, Cthulhu Mythos/克苏鲁/cm, etc.), plus common community Chinese names
- Parsing: concatenated entries (`.st STR45str45DEX50…`), full-width symbols, `:`/`=`, `+/-` deltas, unknown skill names, and English names with spaces
- Deduplication: aliases of the same skill/attribute/characteristic are merged; identical values are ignored, different values raise a "conflicting values" error and reject the whole import (no partial writes)
- Missing skills: cloned from the CoC7 skills compendium with base/properties/icon, or created blank when no entry exists
- Tests: the user-provided full `.st` string plus conflict cases; v13 19/19, v14 17/17

## 0.9.2 — 2026-11-23

Compatibility with Foundry VTT **13.351 + CoC7 7.24**, while keeping 14.369 + 8.16 support.

- Manifest: `compatibility.minimum` is now `13.351`, `verified` 14.369; CoC7 minimum is 7.24
- Skill values: on 7.24 a character's `system.value` is a `null` / `-1` placeholder; the real value lives on `item.value` / `rawValue` / `adjustments`. 8.16 is where the getter moved into `system.value`. A new `scripts/compat.js` reads the right one, fixing skills, summary, favorites and Credit Rating all showing 0
- Legacy data: with the occupation/interest option disabled, old 7.24 `system.value` is migrated into `adjustments.experience` before editing, so the displayed value and edited value cannot diverge
- Skill base: 7.24 has no `adjustments.base`; fall back to `system.base` / the `item.base` formula getter
- Weapons: 7.24 has no `system.skillMain` / `getSkillByName`; resolve by `skill.main.id`, name or CoC-ID, and read the skill value through the shared helper
- Growth: 7.24 `developSkill` takes an item id, 8.16 `developSkills` takes a uuid; feature-detect and migrate legacy values first
- NPC skill editing: 7.24 non-character skills ignore adjustments; use `item.updateValue()` to write `system.value`
- Attacks-per-round formulas: 7.24 has no `parsedValues()`; fall back to `parseCharacteristics()`
- Books: 7.24 has no `system.books`; the Notes tab reads/writes `book` Item `system.study.progress`
- Money: 8.16 `formattedMonetaryValue("spending")`, 7.24 `actor.cash / assets / spendingLevel`; `ExperiencePackagePointsSpent` casing compatibility
- Mythos Hardened / Insanity Experienced: Actor flags on 7.24, `system.flags.*` on 8.16; both read and write paths handled
- Reload / unload: methods live on the Item in 7.24 (`reload` / `addBullet` / `shootBullets` / `setBullets`) and on `system` in 8.16
- Clear conditions: remove the status AE directly, then call 7.24 singular `unsetCondition` and write the fields, so the AE cannot resurrect the condition
- ApplicationV2: `_onRender` is now async/await; defensive fallbacks for `foundry.applications.instances` and `loadTemplates`; resize handles / context menu use `ownerDocument` for v14 pop-out windows
- Added `tools/compat/run.mjs`: a two-lane Playwright E2E matrix for 13.351 + 7.24 and 14.369 + 8.16 covering skill retention, editing, weapons, NPC, container, conditions, money, books, growth, mythos flags, settings, attacks per round, SAN links and legacy migration

- New module setting "Legacy skill migration: prefer occupation/interest points": occupation skills draw from remaining occupation points, then interest points; non-occupation skills draw from interest points; leftovers go to experience. Unchecked keeps the system behaviour (all to experience)
- New "Import .st" button on the Investigator / NPC banner: paste SealDice `.st` data for characteristics, HP/MP/SAN/Luck and skills (including specializations and `+`/`-` deltas); missing skills are created from the CoC7 skills compendium

## 0.9.1 — 2026-10-28

Ammo column fix: the Investigator Summary and the NPC / Creature Combat weapon tables now share one "Bullets/Mag" design with a reload button.

- The "Ammo" column is now "Bullets/Mag" and shows **loaded bullets / magazine capacity** (CoC7 `system.ammo` / `system.bullets`); the column previously displayed the magazine capacity as if it were the ammo count
- A **reload button** now sits to the left of the count: click to fill the magazine, Shift+click to load one round. It only appears for ranged weapons (melee / no-magazine weapons still show "—"), is hidden without edit permission, and dims when the magazine is full
- The reload button uses a **hand-drawn revolver-cylinder icon** (six chambers around a central axis, tinted by `currentColor`), and the icon-to-number gap is tightened
- **Unloading**: double-click the ammo count to empty the magazine, Shift+double-click to unload one round; the count carries a hover tooltip, with identical behaviour on both sheets
- The reload icon **loses its box**: just the cylinder glyph, with a round highlight on hover
- The **NPC / Creature Combat weapon table** now uses the same design as the Investigator Summary (same data, button, tooltip and light/dark behaviour)
- Narrow layouts: the Investigator Summary hides "Rate / Malf" at a content width ≤500px and "Range" below 420px; the NPC Combat table hides "Alternate skill / Malf" at ≤720px — both keep "Bullets/Mag" and the reload button
- Rebalanced the weapon column widths so weapon names are no longer truncated (`.45 自动手枪`, `李-恩菲尔德步枪`, `韦伯利左轮手枪`, …)
- Fixed the NPC / Creature "Movement" type labels in dark mode, where the select's chevron background tiled over the label and made the text illegible (now solid pills with body-text colour)

## 0.9.0 — 2026-10-26

"Investigator Dossier" visual overhaul. All three sheets now share one 1920s dossier language; features and data structures are unchanged.

### Visual language

- New colour tokens: aged paper `#ece1c8`, brass `#a9863f`, oxblood `#6e1d26`; dark mode is ink leather with brass reflections (`#14151a` / `#c3a76f` / `#b45a63`) rather than an inverted light theme
- Three OFL typefaces bundled locally as woff2: Cinzel (names / tabs / headings), EB Garamond (background and Keeper rich text), Roboto Condensed (data and tables), replacing the old variable TTF files; Chinese falls back to Songti / PingFang and numbers use `tabular-nums`
- Dark lacquered banner: brass side-light, oxblood vignette, Art Deco corner ornaments and a dossier seal; the portrait gets a 3px brass gradient frame with a sepia grade
- Resource cards redrawn: icon badges plus 5px progress bars (10% ticks, low-value pulse); edit mode uses a two-column grid
- Eight hand-drawn SVG shield-shaped characteristic badges: brass outer frame, gilt inner field and diamond finials
- Tables: ink headers, brass hairlines, alternating brass tint and a brass bar on row hover; row icons became brass-outlined mini badges
- Panels / sections / groups: ink section headers, parchment group bands, line-cornered background cards and a ledger-style money strip
- Buttons / chips / inputs: oxblood lacquer primary buttons, brass-outlined ghost buttons, letterpress inputs with a brass focus glow
- Tabs: small-caps Cinzel, brass underglow and a 2px gradient underline, unified across all three sheets
- Empty states / scrollbars: brass dashed frames with a hand-drawn star, brass gradient scrollbar thumbs; texture noise reduced in dark mode
- All three sheets are checked at light / dark, locked / edit, compact mode and 700 / 780 / 1020 px widths

### Investigator sheet

- Banner and all seven tabs (Skills / Summary / Possessions / Background / Growth / Notes / Effects) rebuilt on the new materials
- Skill table, summary chips, background cards, growth records, notes and effects updated together

### NPC / Creature sheet

- The Keeper's combat panel in the same language: combat overview strip, weapon table, special abilities, movement modes, formula mode and Keeper macros
- Banner combat strip (attacks per round / SAN loss / armor) and condition chips redrawn

### Container sheet

- Compact banner (96px portrait / count chips) and contents sections refreshed; empty states and edit-mode buttons unified

### Docs / release materials

- New [docs/05-美术风格设计.md](docs/05-美术风格设计.md) (Chinese): visual tokens, typography, component specs and the render pipeline
- New `docs/promo/`: cover HTML / CSS sources plus the `build-cover.mjs` (cover) and `build-screenshots.mjs` (full screenshot set) build scripts
- Regenerated the cover `docs/screenshots/cover.png` (2400×1260) and the full promo screenshot set
- README / README.en / promo guide updated with the visual selling points and new screenshots; `module.json` bumped to 0.9.0
- Font licensing: Cinzel / EB Garamond / Roboto Condensed are all SIL OFL 1.1 and ship with the module at `module/assets/fonts/licenses/`

## 0.8.3 — 2026-10-22

- Fixed the edit-mode resource area (HP / MP / SAN / Luck) on the NPC / Creature sheet at 780px: labels stacked vertically and progress bars overlapped. It is now a two-column grid, with room left for the input fields and the auto-calculation toggles
- Docs: added NPC / Creature sheet screenshots (combat / edit mode / skills / dark theme) and Container sheet screenshots; README and the promo doc updated

## 0.8.2 — 2026-10-22

The first release to include the Investigator sheet, the NPC / Creature sheet and the Container sheet together.

### New sheet: CoC7 Tidy NPC / Creature Sheet (`npc` + `creature`)

- Opt-in registration that does not replace the system's default sheet; the data model is fully interoperable with the system sheet
- Banner: type / occupation info, HP / MP / SAN / Luck (blank values hidden while locked), DB / Build / MOV / Armor, eight shield-shaped characteristic badges (missing values show `—`), condition chips
- Banner footer: attacks per round (rollable), SAN loss (creates a native system link card via `CONFIG.CoC7Link`), armor notes
- Six tabs: Combat (default) / Skills / Inventory / Description / Keeper (GM) / Effects
- Combat tab: weapon table (attack / roll damage / shotgun range bands), special abilities (talents) quick reference, with the ability to add new ones, and add or remove movement modes
- Edit mode: formula mode (characteristic formulas plus roll characteristics / average), auto-calculation toggles for HP / MP / SAN / DB / Build / MOV, inline editing of resources and derived values
- Skills tab: search / three-way sorting / specialization groups / inline editing of the current value (writes an `adjustments.experience` delta)
- Inventory tab: armor / books / spells / talents / items / statuses sections; collapsing, dragging and quantity editing; no money strip
- Description / Keeper: rich text for `personalDescription` and GM notes (prose-mirror); drag in, execute and delete dice macros
- Formula mode resets when the sheet is closed; the `c7t-npc` class name avoids conflicts with the system's `.npc` styles

### New sheet: CoC7 Tidy Container Sheet (`container`)

- Compact banner: 96px portrait / name / item count / count chips summarized by type
- Four tabs: Contents (default) / Description / Keeper (GM) / Effects
- Contents tab: weapons / armor / books / spells / talents / items / statuses sections; collapsing, quantity editing, drag-to-reorder in edit mode, group `+` buttons; empty groups only appear in edit mode
- Description / Keeper use prose-mirror; containers have no condition data, so no clear-conditions control is shown
- Opt-in registration via `types: ["container"]`; new `styles/container.css`

### Investigator sheet

- Resource cards (HP / MP / SAN / Luck) support drag-to-reorder (unlocked only, saved per actor)

### Refactor

- The base class now holds shared actions (lock / checks / items / effects / conditions / sorting / grouping) and shared listeners (skill search / context menu / row drag sorting / quantity)
- Extracted `parts/tabs-nav.hbs` as shared tab navigation used by all three sheets; unified the override of Foundry core's expanded `nav.tabs` layout
- `view-data` characteristics gained formula / blank fields, and resources gained blank markers; `tabs-data` weapons now read live values through skill getters, and item sections accept type subsets
- Module title changed to "CoC7 Tidy 角色卡" (CoC7 Tidy Sheets) and the manifest lists all three sheets; added `styles/npc.css` and `styles/container.css`

### Fixes

- In edit mode, "Special abilities" entries were squashed to a fixed height and centered by Foundry core button styles, causing text overflow / overlap
- Container sheet portrait had a double border and overflowed into the title area
- The "Special abilities" + button now matches the red "Add movement" button

## 0.7.2 — 2026-10-21

- Effects tab: create effects (unlocked); click a name to open the effect configuration
- Possessions tab: inline editing of item quantities (unlocked)
- Notes tab: inline editing of book reading progress (unlocked)
- Fixed Credit Rating showing as "—": it is now read from the `i.skill.credit-rating` skill
- Fixed drag sorting only taking effect when a row was dropped at the very top: `sort` is normalized to 10/20/30… while dragging
- Layout regression pass at 700 / 780 / 1000 px widths

## 0.7.0 — 2026-10-21

- Three-way skill sorting (value / name / custom), with drag-to-reorder under custom
- Collapsible item groups and drag-to-reorder in edit mode
- In edit mode the skill table splits into Occupation / Personal / Development points, all inline-editable

## 0.6.1 — 2026-10-21

- Growth values can only be changed in edit mode
- Growth tab: per-record growth history, applying a single growth result, manual value edits, creating a module, per-record undo

## 0.5.0 — 2026-10-21

- Settings: compact mode / remember window size / default skill sorting
- Weapon "Roll damage" (handles DB / half DB)
- Notes tab: Mythos flag toggles and clear all conditions; fixed Keeper notes rich text in the locked state

## 0.4.0 — 2026-10-21

- Growth tab: Develop all, growth records grouped by module name, undo
- Context menus and favorites for item / skill rows

## 0.3.0 — 2026-10-21

- Summary tab (weapon quick reference + chips for the six invested-skill categories)
- Possessions / the seven background elements / Growth / Notes / Effects
- Multi-select key connections in Background; background edits save

## 0.2.0 — 2026-10-21

- Skill search, sorting, specialization groups, favorites and development marks
- Banner resources and shield-shaped characteristics in edit mode

## 0.1.0 — 2026-10-21

- Project skeleton: opt-in registration, AppV2 base class, seven-tab framework, banner, dark theme
