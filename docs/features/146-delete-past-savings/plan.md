# Plan: Delete savings from past months, and a delete button on the goal's page

Status: approved
Brief: ./brief.md
Branch: feat/delete-past-savings
Base: origin/main (8b22311e, v1.44.0)

## Approach

Mostly subtraction. The API drops the `month_ended` check from an entry's delete and its restore; adding and editing keep
theirs. Every figure is worked out from the live rows when read, so nothing else needs to change. The entry form shows
**Delete entry** in an ended month too, and a bin joins the goal page's header.

The bin makes the same plain `deleteGoal` call as the form: 204 means the goal was at €0 and is gone, `409 goal_not_empty` opens
`/delete-goal`. Neither screen looks at the balance, so the server alone decides, as in brief 145.

Alternative considered: let the bin read the page's balance and open the warning without a call. It saves one short request, but
still needs the 409 path for a balance that has changed meanwhile, so there would be two rules instead of one.

### Settled

- **Shared code with goal-form:** none extracted. The rule is on the server, and `deleteGoal`, `goalRefusedText`, `/delete-goal`
  and `savingsTab` are already shared. What repeats is "on that 409, push the warning", twice. The form's `run` also serves Save
  and locks a modal, so a shared hook would change more lines than it saves (§1, rule of three).
- **After a delete:** at €0, `router.dismissTo(savingsTab(month))`, as from the form, now with the goal's Undo (user, Gate A).
  The warning screen already goes there, with Undo; its Back returns to the goal's page.
- **The goal's Undo:** the bin, the form and the warning offer the same one, the third use, so it moves out of `delete-goal.tsx`
  into `offerGoalUndo`. The API's restore already takes a goal deleted at €0 (brief 145).
- **A failed delete:** an `ErrorLine` under the header, outside the scroll view, so it shows wherever the page is scrolled to. It
  says "Couldn’t delete. Check your connection and try again.", is announced, and clears on the next press or on leaving the page.
  For `not_found` the page reloads and says "This goal isn’t there any more."
- **Leaving during the call:** the header's Back waits, as in the forms, but the tab bar, a swipe and the browser's Back still
  leave. The page then doesn't navigate, so nobody is pulled back, and the goal's Undo shows on the next screen with an Undo
  bar to gain focus.
- **An entry's Undo still showing:** not passed on any more: the page keeps its bar under the form or the warning. When the goal
  goes, its own Undo takes the bar: one bar at a time, the latest delete's, as everywhere. An entry deleted just before then
  stays deleted, which changes what 139e shipped; tell the user.
- **320pt:** it fits. Inside the 20pt gutters there are 280pt; Back 44 + two gaps of 8 + three buttons and their gaps
  (3 × 44 + 2 × 4 = 140) = 200. This header has no title.
- **The icon:** `Icon.tsx` holds 24×24 stroke paths, some drawn for the app and some copied from Lucide 1.81.0. The bin is
  Lucide's `trash` at that tag (`trash-2` is only its old alias). Its licence is already in `categoryIcons.LICENSE.txt`.
- **A newer app on an older API:** the delete answers `409 month_ended`. The form stays open and says "December has ended, so it
  can’t change.", as `entryRefusedText` does now. That text stays: adding and editing still need it.
- **A goal deleted at €0 since:** restoring its ended-month entry brings the goal back, as for an entry of this month. Entries of
  a deleted goal still can't be deleted, and a goal deleted with its money still comes back only by its own Undo.

## Contracts

- DB: none
- API (shapes unchanged, one refusal fewer on each):
  - `DELETE /api/ledgers/:id/savings/entries/:entryId` → 204; 400, 401, 404 as today; no more 409 `month_ended`.
  - `POST /api/ledgers/:id/savings/entries/:entryId/restore` → 200 `SavingsEntryDto`; the same.
  - `POST …/goals/:goalId/entries` and `PUT …/entries/:entryId` still answer 409 `month_ended`.
- App:
  - `data/entryForm.ts`: `endedEntryText(month: string): string` → "December has ended, so this entry can only be deleted."
  - `data/goalUndo.ts` (new): `offerGoalUndo(ledgerId: number, goal: Pick<SavingsGoal, 'goalId' | 'name'>): void`, which sets the
    pending Undo with "Deleted “Vacation”", `restoreGoal`, and `NOTHING_TO_UNDO` for a `not_found`.
  - `components/Icon.tsx`: `bin` in `PATHS`.
  - No new routes, props or types.
- Reuses: `deleteEntry`, `restoreEntry`, `restoreRefusedText`; `deleteGoal`, `goalRefusedText`, `/delete-goal`, `IconButton`,
  `ErrorLine`, `useAnnouncedError`, `usePushOnce`, `setPendingUndo`, `savingsTab`.
- New dependencies: none

## Version

Bump: minor — 1.44.0 → 1.45.0
Why: §8b "a new capability, and everything that exists keeps working": deleting an ended month's entry is a new user action. The
API only stops refusing something, and installed apps hide that button.

## Slices

About 230 changed lines without the brief and plan, a third of them tests.

- [x] 0. Bump version to 1.45.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.45.0
- [x] 1. Delete and restore savings entries of ended months in the API (~90 lines)
  - Files: apps/api/src/savings/entryRoutes.ts, apps/api/src/savings/routes.ts (comment), apps/api/test/savings.int.test.ts
  - Change: remove both `monthEnded` checks and the import. 404 is then the only refusal, so each transaction returns a boolean
    or the entry/null, as `PUT`'s does. Correct the comments on `savingsEntryRoutes` and `savingsRoutes`: an ended month's entry
    can't be added or changed, only deleted and restored.
  - Tests (savings.int.test.ts):
    - replace "refuses an entry in an ended month" (delete): €100 added and a €30 expense paid in October; the other member
      deletes the entry. September is unchanged; October, November and December show −€30.00, the page too, without the entry;
      the summary's October `savedEur` goes from 70.00 to −30.00. The restore gives every answer back as before. Move the
      `everywhere` helper up to the outer `describe` for it;
    - replace "refuses an entry in an ended month, and its deleted goal stays deleted" (restore) with a row in the
      `it.each` "brings back a goal deleted since": €5.00 on 2026-10-31;
    - "changes no figure of income, budgets…": add `summary?from=2026-10&to=2026-11` and `months/2026-10/balance` at the end of
      its list (it reads by index), then delete and restore an October entry. Give October a category list
      (`storeMonthList`) too, or its balance is null. Delete that entry again before the test's last step, which checks the
      one goal's balance;
    - the 404 test (unknown, deleted, deleted goal's, another ledger's entry) stays; drop its comment about the 409. The `POST`
      and `PUT` ended-month tests stay unchanged.
- [x] 2. Delete savings entries of ended months (~30 lines)
  - Files: apps/mobile/src/app/savings-entry.tsx, apps/mobile/src/data/entryForm.ts, apps/mobile/test/entryForm.test.ts
  - Change: show `endedEntryText` instead of `monthEndedText`, which would now contradict the button. Save hides when `gone` or
    `ended`, Delete entry only when `gone`. `remove` checks `inFlight` and `gone` instead of `locked`, which includes `ended`; the
    fields stay locked. Update the comment on `ended`. The Undo and its refused text stay as they are, and so does the row's hint
    "View this entry": it still opens read-only.
  - Tests: entryForm.test.ts → `endedEntryText` for 2026-12 and 2027-01. | Verify (web at 390px, local API):
    1. an entry of an ended month: fields can't be changed, no Save, the new line, Delete entry;
    2. delete → the goal's page without it, a lower balance and the Undo bar; that month and this one on Savings, Home and
       Statistics count without it; Undo → all back;
    3. a goal that goes below €0 that way reads "€… short";
    4. an entry of this month still saves and deletes; offline, Delete entry shows the error and works on a second press.
- [x] 3. Offer Undo after deleting a savings goal at €0 (~40 lines)
  - Files: apps/mobile/src/data/goalUndo.ts (new), apps/mobile/src/app/delete-goal.tsx, apps/mobile/src/app/goal-form.tsx,
    apps/mobile/src/app/goal/[goalId].tsx, apps/mobile/src/data/savings.ts (comment if stale)
  - Change: move the `setPendingUndo` call of `delete-goal.tsx` into `offerGoalUndo`, unchanged, and call it there and in the
    form's `remove` after `deleteGoal`. Update the form's "no confirm and no Undo" comment.
    Remove the two lines of `edit` on the goal's page that pass an entry's Undo on, and the import: the goal's own replaces it.
  - Verify (web at 390px): a goal at €0 with past figures, deleted from the form → Savings tab with "Deleted “…”" and Undo; the
    past month shows it as Deleted; Undo → a live goal again with the same figures. The warning's Undo still works.
- [x] 4. Add a delete button to a savings goal's page (~60 lines)
  - Files: apps/mobile/src/components/Icon.tsx, apps/mobile/src/app/goal/[goalId].tsx
  - Change:
    - Icon.tsx: `bin`, commented like `income`: `M10 11v6`, `M14 11v6`, `M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6`, `M3 6h18`,
      `M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2`.
    - The page: `<IconButton icon="bin" label="Delete goal" tone="muted">` after the pencil, so farthest from "+", and disabled
      while deleting. The header's Back is disabled meanwhile
      too (`back.disabled`).
    - `remove()`: an `inFlight` ref and a `deleting` state, as in `delete-goal.tsx`, then `deleteGoal(ledgerId, goalId)`.
      - Success: always `offerGoalUndo`; `dismissTo` only if still focused. The lock stays on.
      - `goal_not_empty`: if still focused, `pushOnce({ pathname: '/delete-goal', params: link })`.
      - Anything else: `showError(goalRefusedText(code) ?? <the text above>)`, and `reload()` for `not_found`.
      - Every case but success unlocks the button, and an error that comes after leaving the page isn't shown.
    - One `useFocusEffect` sets a `focused` ref, and on blur unsets it and calls `clearError`.
    - `ErrorLine` between `ScreenHeader` and the scroll view, only while there's a goal, so a gone one isn't reported twice.
  - Verify (web at 390px and 320px, then iPhone; no app test covers screens):
    1. a goal with money, and one below €0 → the warning; Back → the goal's page, unchanged; confirm → Savings tab with Undo;
    2. a goal at €0 → Savings tab at once, without it and with its Undo, which brings it back; also when opened straight from a link;
    3. two quick presses → one request, one warning;
    4. delete a goal's last entry, then the goal while the bar shows → the Savings tab offers the goal's Undo;
    5. offline → the error, which goes on leaving the page; online, a second press works;
    6. a goal deleted in another tab → "This goal isn’t there any more.", no buttons;
    7. slow network: press the bin → Back waits for the answer; press another tab meanwhile → stays there, and the goal's Undo
       shows on the next screen opened that has an Undo bar;
    8. 320px: four 44×44 buttons, none cut off; light and dark; the bin's accessible name is "Delete goal" (VoiceOver on
       iPhone); Delete goal in the edit form still works.
- [x] 5. Name deleting a savings entry in the ended-month rule (~12 lines)
  - Files: .claude/skills/kopiyka-conventions/SKILL.md, .github/skills/kopiyka-conventions/SKILL.md (by `yarn skills:build`)
  - Change: in §3 "An ended month is read-only", replace the sentences on savings: "A savings entry can't be added or edited
    there, nor moved into or out of it (brief 139c). Two things can be done, each with its Undo: deleting a whole savings goal
    (brief 145) and deleting one savings entry (brief 146). They change what ended months show as Saved and Free, never Spent,
    Left, Start or End."
  - Verify: `yarn skills:check`, `yarn format:check`.

## AC → evidence

| AC                                                      | Evidence                                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| An ended month's entry can be deleted by any member     | Slice 1, the new delete test (by the other member, four months, page, summary); slice 2: 2   |
| Undo brings the same entry and figures back             | Slice 1, the same test's restore, and the €5.00 October row; slice 2: 2                      |
| No edit, adding or moving in an ended month             | Today's `POST` and `PUT` ended-month tests, unchanged; slice 2: 1                            |
| No change to Spent, Left, Start or End                  | Slice 1, the extended "changes no figure…" test                                              |
| Below €0 it shows as short                              | Slice 1, −€30.00 in the new test; slice 2: 3                                                 |
| The bin warns, or deletes at €0 at once                 | Today's `DELETE …/goals/:goalId` tests (409 or 204); slice 4: 1–2                            |
| A goal deleted at €0 can be undone                      | Today's "keeps the past figures of a goal at €0…" restore test; slice 3's check; slice 4: 2  |
| As easy to press as its neighbours, and named           | `IconButton` is 44×44 with a required label; slice 4: 8                                      |
| Another ledger's entry can't be deleted or brought back | Today's 404 tests for both routes, with October entries, and the non-member tests, unchanged |

## Not doing (YAGNI)

- A shared "delete goal" hook for the form and the page (see Settled).
- A red bin, or a new `IconButton` tone: the warning or the €0 balance is the safeguard.

## Risks

- Something might store a month's Saved or Free, and go stale — disproven by slice 1: lists, page and summary are compared after
  the delete and the restore.
- `dismissTo` from the page itself, not from a modal over it — the page's tab bar already does it; slice 4: 2.
- A tab pressed during the call can show the goal on the Savings tab until its next reload, without the Undo bar yet — accepted:
  opening it says it isn't there any more.

## Open questions

- None.

## Follow-ups

- None.

## Deviations

- Slice 4: after a delete the page was left during, the lock comes off, or Back would stay disabled on a page that's only covered
  by another. Still focused, it stays on.
- Web checks done on 2027-01-01, at 390px unless said: slice 2: 1–4 (4's January entry opened, not saved); slice 3; slice 4: 1–8 with
  320px and dark, where the goal below €0 (1) was checked in brief 145. Not done: iPhone and VoiceOver.

## Consolidate

- `offerGoalUndo` — EXTRACT, planned in slice 3: the bin, the form and the warning all call it.
- `remove` on the goal's page — LEAVE. The form's goes through `run`, which also saves and locks a modal; here the page can be
  left, so what happens after the answer differs. The rule itself is on the server.
- `endedEntryText` — LEAVE. `lockedText` and `monthEndedText` start the same and say something else.
