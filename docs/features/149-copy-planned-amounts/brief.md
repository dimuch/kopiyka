# Budget: copy last month's planned amounts with its categories

Type: feature

## Why

An empty month on the Budget tab offers "Copy December's categories", but every copied category starts at €0 (brief
036). Most amounts stay the same from month to month, so each one has to be typed again.

## What

The same button, in the same place, now copies each category together with the amount planned for it last month.

- One button. There is no "categories only" choice; an amount that should differ is edited afterwards.
- The button's text says that the amounts come too.
- The copy works even when the amounts add up to more than the new month's income, or the month has no income yet. This
  is a deliberate exception to brief 060's rule, for the copy only. Remaining then shows below zero until income is
  added or amounts are lowered.
- As today, only a month with no categories can be copied into, and an ended month can't change.

## Acceptance criteria

- [ ] Given December has categories with planned amounts and January has none, when I copy, then January has the same
      categories, names and planned amounts, and December is unchanged.
- [ ] A category with no planned amount in December is €0 in January.
- [ ] A category removed from December is not copied, and neither is its amount.
- [ ] Given January's income is lower than the copied total, or there is none, the copy still succeeds with every
      amount, and the Budget tab shows Remaining below zero.
- [ ] After such a copy, adding income and lowering an amount work; raising an amount above income is still refused.
- [ ] Given January had categories that were all removed, the copy takes December's amounts, not January's old ones.
- [ ] A month that already has a category, an ended month, and a previous month without categories are refused as today.
- [ ] The button's text mentions the amounts, and the demo build copies them too.

## Out of scope

- Filling in amounts for a month that already has its categories.
- A "categories only" copy.
- Copying income (brief 061 has its own button) or expenses.
- Any other change to the income rule.

## Notes

- This replaces brief 036's rule "A copy starts every amount at €0".
- Known effect of brief 060's rule: while a month is above its income, Undo of a category removal is refused when it
  brings back a planned amount. Copying above income makes that case more common.
- Decided by the user on 2027-01-01: one button with amounts, copy even above income, empty months only.
