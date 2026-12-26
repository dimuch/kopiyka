# Tab bar: names on hover, Savings third, a new Income icon

Type: feature

## Why

The tab bar shows seven icons and no text. On the web, nothing tells a mouse user which tab an icon opens until they
click it. Savings sits after Expenses, away from Income, where the money it sets aside comes from. Income's arrow into a
tray also reads as "download".

## What

- On the web, hovering a tab shows its name in a small tooltip above the icon. Tabbing to it with the keyboard shows it
  too.
- The order becomes Home, Income, Savings, Budget, Expenses, Statistics, Settings, on the web and on iOS.
- Income gets a new icon, a banknote with an arrow in (Lucide's `banknote-arrow-down`), everywhere the app draws the Income icon (the tab bar and Home's card).

## Acceptance criteria

- [ ] On the web, hovering a tab shows its title above the icon, and it goes away when the pointer leaves.
- [ ] On the web, moving keyboard focus to a tab shows the same tooltip, and Escape hides it.
- [ ] The tooltip is readable in light and dark, stays inside the window for the first and last tab, and never takes a
      click meant for the page.
- [ ] A tap on a phone, on iOS or in a mobile browser, leaves no tooltip behind.
- [ ] Screen readers read each tab's name once, as they do now, with the invite count on Settings.
- [ ] Savings is the third tab, and iOS reads it as "Savings, tab, 3 of 7".
- [ ] The tab bar and Home's Income card show the new Income icon, in the app and in the demo.

## Out of scope

- Text labels under the icons.
- Tooltips on other icon buttons.
- The order of Home's cards.
- New tabs in the demo, which has no Savings.

## Notes

The bar is one component, `TabBar.tsx`, on the tab pages and on the pages above them. The order is in `src/tabs.ts`.
