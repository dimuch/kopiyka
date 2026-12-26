# Plan: Tab bar: names on hover, Savings third, a new Income icon

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/tab-bar-tooltips
Base: origin/main (`c1ce0f57`, v1.41.1)

## Approach

Three small changes. `TABS` in `src/tabs.ts` is reordered, and the bar, the navigator and iOS's "3 of 7" follow it. The
`income` paths in `Icon.tsx` are replaced, and the bar and Home's card follow, in the app and the demo. `TabBar` draws
the tooltip itself on web: one `useState` for the tab whose title shows, set by hover and keyboard focus.

Alternative considered: the browser's `title` attribute, which is smaller. It lost because browsers don't show it on
keyboard focus, Escape can't hide it, and we can't place it above the icon.

## Contracts

- DB: none
- API: none
- App: `TabBar`'s and `PageTabBar`'s props don't change. `IconName` keeps `income`; only its paths change.
- Reuses: `Text` (`captionMedium`, `color="bg"`), `Icon`, the `space` and `radius` tokens, `PlatformPressable`'s own
  hover, focus, blur and key events
- New dependencies: none. No new module either, so `demo-modules.txt` doesn't change.

### The Income icon

Lucide's `banknote-arrow-down`, the same at tag 1.81.0 (the version `categoryIcons.ts` copies) and on `main` today. The
circle (`cx 12, cy 12, r 2`) is two arcs, and `m16 19` starts its path, so it equals `M16 19`. Rendered beside the
original, it looks the same.

```ts
income: [
  'M12 18H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5',
  'M16 19l3 3 3-3',
  'M18 12h.01',
  'M19 16v6',
  'M6 12h.01',
  'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
],
```

It is under Lucide's ISC licence, already in `categoryIcons.LICENSE.txt`, and isn't on its Feather (MIT) list.

### The tooltip

State: `const [tip, setTip] = useState<TabName | null>(null)`, so at most one shows and the last event wins. These
props go on each `PlatformPressable` on web only (an `isWeb` const, as in `NameCombobox`), since an iPad's trackpad sends
hover too. `hide(name)` is a functional update, `setTip((now) => (now === name ? null : now))`: `useHover` keeps the leave
listener from hover start, so a handler that read `tip` directly would see the old value.

| Prop         | Does                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `onHoverIn`  | shows it                                                                                                                                        |
| `onHoverOut` | hides it                                                                                                                                        |
| `onFocus`    | shows it if `(event.currentTarget as unknown as Element).matches(':focus-visible')`; the cast needs a comment (RN's type isn't the DOM element) |
| `onBlur`     | hides it                                                                                                                                        |
| `onKeyDown`  | hides it when `event.nativeEvent.key === 'Escape'`                                                                                              |

View: the last child of the pressable, an `aria-hidden` wrapper around a bubble with `tab.title` (not `label`, so no
invite count).

- Wrapper: `position: 'absolute'`, `bottom: '100%'`, `paddingBottom: space.xs`, `alignItems: 'center'`,
  `pointerEvents: 'none'`. Horizontally: first tab `left: 0, minWidth: '100%'`; last tab `right: 0, minWidth: '100%'`;
  the others `left: 0, right: 0`. A bubble wider than an edge tab then grows inwards, with nothing to measure. First and last go by position in `tabs`, since the demo's last tab is Expenses.
- Bubble: `backgroundColor: colors.text`, `radius.sm`, padding `space.sm` by `space.xs`. Its text is `colors.bg`:
  17.7:1 in light, 16.5:1 in dark.
- No `numberOfLines`: react-native-web would cut the title to the tab's width.

### What was checked

I read `PlatformPressable` and react-native-web's `Pressable` and `useHover`, then ran the real `PlatformPressable` with
these props in headless Chrome, with mouse, keyboard and touch input:

- **Hover** comes from `pointerenter`/`pointerleave`, and `useHover` ignores `pointerType: 'touch'`. A tap and a long
  press sent no hover event.
- **Focus** fires on a tap and on a mouse click too, so `onFocus` alone would leave a tooltip behind. `:focus-visible`
  was false for both and true for Tab.
- **Pointer**: moving up from the tab onto the tooltip ended the hover, so it doesn't catch the pointer.
- **Edges**: at 320pt "Settings" is 63pt wide on a 44pt tab, and centred it would leave the window by about 4pt. With
  the rule above, the first and last stay 6pt inside at 320 and at least 20pt at 402. "Settings" then sits 6pt (402) to
  10pt (320) left of its icon's centre, still over the icon.
- **Screen readers**: Chrome's accessibility tree lists each tab once, by its `aria-label`.
- **Focus ring**: the app's solid ring (`FocusStyles`) stays around the tab and doesn't wrap the tooltip.

## Version

Bump: minor — 1.41.1 → 1.42.0
Why: §8b "a new capability, and everything that exists keeps working": on the web, people can now see a tab's name
before opening it. The order and the icon alone would be `patch`.

## Slices

- [x] 0. Bump version to 1.42.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.42.0
- [x] 1. Put Savings third in the tab bar (~10 lines)
  - Files: src/tabs.ts, test/tabList.test.ts, test/tabItems.test.ts
  - Change: move the `savings` row to after `income`. The demo's list has no Savings and already matches.
  - Tests: `tabList.test.ts` "lists the seven tabs in bar order…" and `tabItems.test.ts` "keeps the seven tabs…" expect
    the new order; change them first and see them fail.
- [x] 2. Draw Income as a banknote with an arrow (~12 lines)
  - Files: src/components/Icon.tsx
  - Change: the paths above, with a comment naming Lucide's icon, as `savings` has.
  - Verify: web at 402, light and dark: the bar (active and not) and Home's Income card; the same in the demo.
- [x] 3. Show a tab's name on hover and keyboard focus on the web (~65 lines)
  - Files: src/components/TabBar.tsx, docs/design/design-system.md
  - Change: the state, props, view and styles above. `Text` from `@/components/Text` draws the title, so the badge's
    React Native `Text` is imported as `NativeText`. The design doc's `TabBar` row gains the tooltip.
  - Verify: the manual checks below, and hovering the first and last tab in the demo. There is no pure logic to unit test (conventions §6).

File paths are under `apps/mobile` unless they start with `docs/` or are `package.json`. About 90 changed lines.

## AC → evidence

"Web" is the in-app browser at 402 and 320 wide, on a tab page and on a page above the tabs (a category).

| AC                                   | Evidence                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hover shows the title, leaving hides | Web: move over all seven tabs, then off the bar                                                                                                                  |
| Keyboard focus shows, Escape hides   | Web: Tab through the bar; Escape hides it and focus stays; the next Tab shows the next title                                                                     |
| Readable, inside, takes no click     | Web, light and dark: Home and Settings at 320 and 402, no sideways scroll; `document.elementFromPoint` at the tooltip's centre returns the page, not the tooltip |
| A tap leaves none                    | iPhone app, and Safari on the iPhone against the web build: tap and long-press tabs, then tap the page                                                           |
| Names read once                      | Web: the accessibility tree has "Settings, 1 invite" once with its tooltip open, with an invite pending                                                          |
| Savings third, "3 of 7"              | `tabList.test.ts`, `tabItems.test.ts`; iPhone: VoiceOver on Savings                                                                                              |
| New Income icon, app and demo        | Slice 2's checks on both web builds; iPhone: the bar and Home's card                                                                                             |

## Not doing (YAGNI)

- A shared `Tooltip` component: one caller.
- A delay, a fade, or hiding on click.
- Escape for a tooltip opened by hover while focus is elsewhere: the brief asks for Escape on keyboard focus, and it
  would need a listener on the document.
- The savings-aware order in `tabs.test.ts`'s `ALL`: it is sample navigator state, not the bar's order.

## Risks

- iOS Safari could send mouse-type pointer events after a tap, unlike Chrome's touch emulation — checked in slice 3 on
  the iPhone. If it does, show the tooltip only when `matchMedia('(hover: hover)')` matches.
- The tooltip reaches 28pt above the bar and the Undo bar starts at 16pt, so they overlap by 12pt while both show. Clicks
  still reach Undo — slice 3 checks it by deleting an expense and hovering the bar.

## Open questions

- Blocking? No — Lucide tags `banknote-arrow-down` "withdraw", "expense" and "out", and tags `banknote-arrow-up`
  "income", "deposit" and "in": the reverse of how the brief reads the arrow. Assumption: keep the down arrow, as the
  user chose it. Switching changes only slice 2's paths.

## Follow-ups

- `docs/design/design-system.md` still describes the round "+" beside the tab bar in four places (the `TabBar` row,
  control heights, `shadow.float` and the roll-out list), but it was removed.

## Deviations

- slice 3: the design doc describes the tooltip in the paragraph on the tab bar, not in the table's row — a longer row
  re-aligns the whole table.

## Consolidate

- `useTooltip` in `TabBar.tsx`: LEAVE. No other hover or tooltip code in the app, and one caller.
- `isWeb` in `TabBar.tsx`: LEAVE. The same one-line constant as `NameCombobox.tsx` and `api/client.ts`, by habit of the
  repo.
