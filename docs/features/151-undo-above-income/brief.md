# Undo a category removal even above the month's income

Type: fix

## Why

Removing a category from a month also deletes its expenses there, and the confirmation says "You can undo right after."
But while the month is planned above its income, Undo of a category with a planned amount is refused with "Planned would
exceed income by …". The expenses can't be brought back in the app.

Since brief 149 the copy button can put a month above its income, so this now happens easily: copy last month's plan
before entering any income, remove a category by mistake, press Undo.

## What

Undo of a category removal never looks at income. It puts back what the removal took: the category, its planned amount
and the expenses deleted with it. If that leaves the month planned above its income, what is left to plan shows below
zero, as after a copy.

The income rule (brief 060) stays as it is for everything else.

## Acceptance criteria

- [ ] Given a month with no income, or planned above it, when I remove a category with a planned amount and expenses and
      press Undo, then the category, its amount and those expenses are back, and no refusal shows.
- [ ] The same works when the month was within its income at the removal and something changed before Undo: another
      amount was raised, or income was lowered.
- [ ] After such an Undo, the Budget tab shows what is left to plan below zero.
- [ ] An expense deleted on its own before the removal stays deleted.
- [ ] Afterwards, raising an amount, adding a category with an amount, and lowering or deleting income are still refused
      when they would leave the month above its income. Adding income and lowering an amount still work.
- [ ] Undo is still refused, writing nothing, when the month has ended or another category in the month now has the name.
- [ ] The demo build does the same.

## Out of scope

- Any other change to the income rule, including for the copy button.
- Undo after the month has ended, or when its name is taken: both stay refused with their own messages.
- Undo for income items, which has never existed.
- Keeping the Undo bar on screen longer, or another way to bring a removed category back.

## Notes

- This replaces one line of brief 060's rule: "Undo of a category Remove or a category delete that brings a planned
  amount back". Two tests state the old behaviour and change with it: "refuses an Undo that brings a plan back above
  income, writing nothing" (API) and "refuses a restore that brings planned back above income" (demo).
- Accepted effect: someone can remove a category, plan its money elsewhere and then press Undo, and the month ends above
  its income. Left to plan shows it.
- The check is in `restoreToMonth` (`apps/api/src/categories/monthLists.ts`) and in the demo's restore route
  (`apps/mobile/src/demo/categoryRoutes.ts`). `delete-category.tsx` also has the refusal's text for the Undo bar.
- No confirmation text changes: "You can undo right after" becomes true above income too.
- Brief 150 (savings lower the month's income), planned at the same time, makes months above income more common and
  mentions this problem. Whichever merges second rebases on the other.
- Decided by the user on 2027-01-02: always let Undo work, even above income.

## Open questions

- None.
