# Plan: One submit hook for the modal forms

Status: approved (2027-01-02)
Brief: ./brief.md
Branch: chore/form-submit-hook
Base: origin/main (3636c60a, v1.51.1; planned on 36f0cc0e, none of the files below changed since)

## Approach

A new `useFormSubmit(setBusy)` next to `announcedError.ts` owns the in-flight lock, `gone` and the error, and drives the
screen's `busy`. Its `runAction(action, refused)` takes the lock, runs the action and, when it rejects, asks the form's
`refused(err)` for the text and whether the form is gone, then unlocks. Each form keeps its texts, its `gone` rule and its
way of leaving: they move from its `catch` into `refused`, and from its `try` into `action`. The four forms that save
_and_ delete or clear keep their small local `run(action, failed)`, now built on `runAction`, so their callers hardly change.

Each form keeps its one-line reason for `gone` ("The month ended, or the item left it meanwhile…"), moved next to `isGone`
in its `refused`: the reasons differ per form.

Alternative considered: the hook returns `setGone` and `refused` calls it and `showError` itself. That moves the catch
bodies unchanged, but every form could then forget one, and the hook would own `gone` in name only.

**Guards.** Lock and guard sit together in `runAction`, after validation, so an invalid field still never locks a form.
Each validating save starts with `if (locked) return;` (`busy || gone` in `CategoryForm`) in place of
`if (inFlight.current || gone) return;`. The two together are equivalent to today's guard:

- Two presses before a re-render run the same closure, so they read the same fields. A valid pair passes validation twice
  and `runAction` drops the second; an invalid pair shows the error twice, as today.
- Delete and then Save with an invalid field, in one tick, would now show the field's error too. Only a script can do that:
  a re-render comes between real presses. No second request is sent.
- After a re-render `locked` is already true, so a late Return can't put a field error on a form that is saving.

The delete and clear handlers need no guard of their own. `savings-entry`'s `remove` must **not** get `locked`: that
includes `ended`, and an ended month's entry can be deleted (brief 146). `runAction` also checks `gone`, which the two
delete confirmations didn't; their button isn't rendered when gone, so nothing changes.

## Contracts

- DB, API: none
- App: `apps/mobile/src/formSubmit.ts`

  ```ts
  /** Why an action didn't go through, for the form that ran it. */
  interface Refusal {
    /** Shown and announced; null when the form opened another screen instead. */
    text: string | null;
    /** What the form works on can't be changed any more, so pressing again can't help. */
    isGone: boolean;
  }

  export function useFormSubmit(setBusy: (busy: boolean) => void): {
    error: string | null;
    showError: (text: string) => void;
    clearError: () => void;
    gone: boolean;
    runAction: (action: () => Promise<void>, refused: (err: unknown) => Refusal) => Promise<void>;
  };
  ```

  `runAction`, in this order (today's order in all seven forms):
  1. return if the lock is taken or the form is `gone`;
  2. lock, `setBusy(true)`, `clearError()`;
  3. `await action()`, which also leaves the screen. On success **nothing is released**;
  4. on a rejection: `refused(err)`, `setGone(isGone)`, `showError(text)` unless null, unlock, `setBusy(false)`.

  `refused` gets the raw `err`, because income and categories need `err.body`, not only its code. `text: null` has one
  caller (`goal_not_empty` in `goal-form.tsx`). The JSDoc says that `busy` is the screen's because its header's Back waits
  too; the two comments inside say why the lock is a ref and why a success keeps it.

- Reuses: `useAnnouncedError`; every form's existing text helpers, untouched
- New dependencies: none

## Version

Bump: patch — 1.51.1 → 1.51.2
Why: §8b, "behaviour-preserving refactor" that touches shipped app code

## Slices

- [x] 0. Bump version to 1.51.2
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.51.2
- **Before slice 1, no commit:** walk "Browser check" on the base code and fill the Base column. This is the
  characterization step: the forms have no automated tests. Commit the filled column with slice 1.
- [x] 1. Add useFormSubmit and use it in the actual end form (~150 lines)
  - Files: apps/mobile/src/formSubmit.ts, apps/mobile/src/app/actual-end.tsx, apps/mobile/demo-modules.txt,
    apps/mobile/test/formSubmit.test.ts
  - Change: the hook; `run` calls `runAction`; `save` starts with `if (locked) return;`; `clearToCalculated` drops its
    guard. Add `src/formSubmit.ts` to `demo-modules.txt` before `src/format.ts` (the list is in code-unit order).
  - Tests: `formSubmit.test.ts`, five cases on the real hook, listed below. Break the hook by hand (drop the
    `inFlight.current` check, then the unlock) and see them fail.
  - Verify: browser check, actual end. `yarn mobile export:web && yarn mobile check-builds`.
- [x] 2. Use the submit hook in the income and category forms (~95 lines)
  - Files: apps/mobile/src/app/income-item.tsx, apps/mobile/src/components/CategoryForm.tsx
  - Change: as slice 1. `deleteItem` keeps `if (!remove) return;`. `CategoryForm` calls `runAction` from its `submit` and
    keeps both "a corrected save can still go through" comments.
  - Tests: overIncome.test, categoryForm.test and categoryName.test pass unmodified.
  - Verify: browser check, income item and category.
- [x] 3. Use the submit hook in the two delete confirmations (~105 lines)
  - Files: apps/mobile/src/app/delete-category.tsx, apps/mobile/src/app/delete-goal.tsx
  - Change: `remove` is one `runAction` call; `clearError` isn't taken from the hook, as nothing else uses it.
  - Tests: categoryRemove.test, goalForm.test and monthEnded.test pass unmodified.
  - Verify: browser check, remove category and delete goal.
- [x] 4. Use the submit hook in the savings forms (~90 lines)
  - Files: apps/mobile/src/app/savings-entry.tsx, apps/mobile/src/app/goal-form.tsx
  - Change: as slice 1. `savings-entry`'s `save` keeps `locked` with `ended`; its `remove` has no guard. `goal-form`'s
    `refused` opens `/delete-goal` on `goal_not_empty` and returns `{ text: null, isGone: false }`; its
    `err instanceof ApiError && current ? err.code : null` stays, so a `not_found` while adding isn't "gone".
  - Tests: entryForm.test, goalForm.test and savingsFigures.test pass unmodified.
  - Verify: browser check, savings entry and savings goal. Then the final checks: `rg -n "inFlight" apps/mobile/src`
    finds none of the seven files; `find-short-names.sh --diff origin/main` exits 0;
    `yarn mobile export:web && yarn mobile check-builds` passes.

Total ~440 changed lines, about 325 of them the seven `catch` blocks counted as removed and added again. It's slightly
over ~400. If that's too much for one review, cut after slice 3 and do the savings forms in a second PR.

The same edits were drafted in a temp copy of the app while planning: typecheck and lint were clean there.

### Unit tests (slice 1)

The hook isn't pure, but it can be tested in Node without a new dependency: `renderToString` from `react-dom/server`
renders a probe component once and hands out the hook's result. The lock is a ref, so it keeps working after the render;
`setBusy` and `announceForAccessibility` are spies (`vi.mock('react-native', …)`, as client.test.ts does). State set after
a server render is dropped, so `gone` and `error` as shown are left to the browser check.

- two `runAction` calls in one tick run the action once
- after a success a second call runs nothing, and `setBusy` was called only with `true`
- a refusal passes the error to `refused`, announces its text and calls `setBusy` with `true`, then `false`
- after a refusal the next call runs the action again
- a `null` text announces nothing and still unlocks: the next call runs its action

## Browser check

**Done on 2027-01-02, by script.** The steps below ran as a script in the browser, each form in its own 390×844 frame,
against the local API and dev database with the throwaway user: 13 cases, 74 recorded steps (requests, texts, button and
field states, where the form goes, Undo). Two recordings of the old code and two of the new are byte-identical, so the
Base and After columns stay empty. With the lock removed from the hook, two presses in one tick send two requests instead
of one. Cases that go Back ran alone: frames in one tab share its history, so one case's Back moved another's page.

**Where.** Local API and dev database only, never production. Check that `DATABASE_URL` points at 127.0.0.1 before
starting, and use a fresh user from
`yarn api create-user --username claude-qa-153 --email claude-qa-153@example.test`. Delete it at the end. The worktree has
no `apps/api/.env`; the main checkout's has the dev settings.

**Ports.** While this was planned, 3000 and 8081 were in use by another worktree's session. Don't stop them. The dev web
build always calls port 3000, so either wait for them, or use the `export:web` build, which calls its own origin: serve
`dist` on :8091 with a small script in the temp dir that passes `/api` to this worktree's API on `PORT=3100`. Open it as
`http://127.0.0.1:8091`, not `localhost`: cookies ignore ports, so `localhost` would sign the other session out.

**Helper.** At 390×844, paste this in the page after each full load (in-app navigation keeps it):

```js
window.realFetch ??= window.fetch;
window.sent = [];
window.nextAnswer = null; // null: the real API · 'offline' · { status, body }
window.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  if (method === 'GET') return window.realFetch(url, init);
  window.sent.push(`${method} ${new URL(url, location.href).pathname}`);
  const answer = window.nextAnswer;
  window.nextAnswer = null;
  await new Promise((done) => setTimeout(done, 800)); // long enough to see the busy state
  if (answer === null) return window.realFetch(url, init);
  if (answer === 'offline') throw new TypeError('offline');
  return new Response(JSON.stringify(answer.body), { status: answer.status });
};
window.press = (label, times = 1) => {
  // The last visible match: the screen under a modal stays mounted and can have the same label.
  const button = [...document.querySelectorAll('button, [role="button"]')]
    .filter((element) => element.textContent.trim() === label && element.checkVisibility())
    .at(-1);
  for (let count = 0; count < times; count += 1) button.click();
};
```

**Two presses in one tick** are `press('Save', 2)`: both clicks run inside one script, before React re-renders, so the
disabled button can't help and only the lock can. `sent` must have exactly one item. Prove once that the check bites: with
the lock's check removed from `actual-end.tsx` on the base (then from the hook in slice 1), it has two. Restore the line.

**Every form, each time:**

1. **Success:** `press(<button>, 2)`. One request; while it's in flight Back is disabled and the button shows its
   spinner; then the form closes to the screen named below. No second request is sent while it closes.
2. **Refusal that keeps the form open:** set `nextAnswer`, press. The text shows, the buttons and fields work again, and
   typing clears the text. Then press again with the real API: it goes through, so the lock was released.
3. **Gone:** set `nextAnswer`, press. The text shows, the action buttons disappear, the fields are disabled, Back works.
4. **Invalid field,** where the form has one: the field's text shows, `sent` is empty, and a corrected save goes through.

"Real" below means the API itself refuses, with `nextAnswer` left null. Month texts assume the check runs in January 2027.

| Form, button                              | Success goes to                                                    | Keeps the form open                                                                                                                         | Gone                                                                                                                                   | Base | After |
| ----------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----- |
| Actual end: Save                          | Budget, with the new End                                           | `'offline'` → "Couldn’t save. Check your connection and try again."                                                                         | `{ status: 409, body: { error: 'no_balance' } }` → "January 2027 has no balance yet."                                                  |      |       |
| Actual end: Use calculated end            | Budget, with the calculated End                                    | `'offline'` → "Couldn’t clear. …"                                                                                                           | as Save                                                                                                                                |      |       |
| Income item: Save (add, edit)             | Income, item listed                                                | Real: an edit below the month's plan → "Planned would exceed income (…) by ….", then a smaller cut saves                                    | Real: add at `/income-item?month=2026-12` → "December has ended, so it can’t change."                                                  |      |       |
| Income item: Delete item                  | Income, item gone, no Undo                                         | `'offline'` → "Couldn’t delete. …"                                                                                                          | Real: delete it in a second tab first → "This income item isn’t in January any more."                                                  |      |       |
| Category: Save (add, edit)                | Budget, row shown                                                  | Real: a name already in the month → "You already have a category called …"; real: a plan above income → "Planned would exceed income …"     | Edit, `{ status: 409, body: { error: 'month_ended' } }` → "January has ended, so it can’t change."; real `not_found` from a second tab |      |       |
| Remove category                           | Budget from the form, Home from the category page; Undo bar        | `'offline'` → "Couldn’t remove. …"                                                                                                          | Real: remove it in a second tab first → "“…” isn’t in January any more."                                                               |      |       |
| Savings entry: Save (add, edit)           | the goal's page or Savings                                         | `{ status: 503, body: { error: 'rate_unavailable' } }` → "The NBU rate for that day isn’t available. Try again later."                      | Real: edit one deleted in a second tab → "This entry isn’t there any more."                                                            |      |       |
| Savings entry: Delete entry               | the goal's page; "Deleted … from “…”" with Undo, which restores it | `'offline'` → "Couldn’t delete. …"                                                                                                          | as Save                                                                                                                                |      |       |
| Savings goal: Save (add, edit)            | the goal's page or Savings                                         | `'offline'` → "Couldn’t save. …"; **adding**, `{ status: 404, body: { error: 'not_found' } }` → the same text, and the form is **not** gone | Real: edit one deleted in a second tab → "This goal isn’t there any more."                                                             |      |       |
| Savings goal: Delete goal, goal at €0     | Savings, past the goal's page; "Deleted “…”" with Undo             | `'offline'` → "Couldn’t delete. …"                                                                                                          | as Save                                                                                                                                |      |       |
| Savings goal: Delete goal, goal has money | real refusal: **the warning opens once, no error shows**           | Back from the warning: the form still saves                                                                                                 | not applicable                                                                                                                         |      |       |
| Delete goal (the warning)                 | Savings, past the form and page; "Deleted “…”" with Undo           | `'offline'` → "Couldn’t delete. …"                                                                                                          | Real: delete it in a second tab first → "This goal isn’t there any more."                                                              |      |       |

Also once, for the one guard that differs: a savings entry in an ended month opens with no Save and disabled fields, and
Delete entry works. The API refuses to add one there, so move a QA entry's date back with SQL in the dev database
(`UPDATE savings_entries SET entry_date = '2026-12-15' WHERE entry_id = <id>`, after checking the id is the QA user's).

A second tab has no helper, so its changes are real requests and aren't delayed. The console must stay free of new errors.

## AC → evidence

| AC                                                | Evidence                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seven forms use the hook, none has its `inFlight` | `rg -n "inFlight" apps/mobile/src` after slice 4; `rg -l "useFormSubmit" apps/mobile/src` lists the seven and the hook                                                                |
| Checks, texts, `gone`, navigation, Undo unchanged | Browser check: the scripted recordings of the old and new code are identical; a success stays locked: formSubmit.test "after a success a second call runs nothing" and browser step 1 |
| A goal with money opens the warning               | Browser check, "Delete goal, goal has money"                                                                                                                                          |
| Web check of each form at 390×844                 | Browser check, steps 1–3 for each row; two presses, one request                                                                                                                       |
| `demo-modules.txt` changes only by the new module | `git diff origin/main -- apps/mobile/demo-modules.txt` is one added line; `check-builds` passes in slices 1 and 4                                                                     |
| Short names clean                                 | `.claude/skills/kopiyka-refactoring/scripts/find-short-names.sh --diff origin/main` exits 0                                                                                           |
| Existing tests pass unmodified                    | `git diff --stat origin/main -- 'apps/*/test'` lists only formSubmit.test.ts; app 682 → 687, API 790 + 2 skipped and mcp 333 unchanged                                                |
| Version bumped one patch                          | slice 0                                                                                                                                                                               |

## Not doing (YAGNI)

- `expense.tsx`, `goal/[goalId].tsx`, `members.tsx`: excluded by the brief. Also left: `settings.tsx`, `invites.tsx` and
  `useCopyPrevious.ts`, which have their own locks but aren't modal forms.
- `locked` from the hook: it's one line per form, `savings-entry` adds `ended` to it, and two forms don't need it.
- Passing the error's code, a default text or a `leave` option into the hook: each would serve only some of the forms.
- Replacing `delete-category.tsx`'s `Removing` type and frame with `Saving` and `ModalFormScreen`: not in the brief.
- `refactor-roadmap-2026-11.md` says "no generic busy/action hook"; it's a dated record, so it stays.

## Risks

- The lock is released after a success, and a form sends twice while it closes — disproven by slice 1's unit test and
  each form's browser step 1.
- A form loses or swaps a text, its `gone` rule or its destination while moving — disproven per slice by comparing the
  After column with Base.
- `locked` gets into `savings-entry`'s `remove`, and ended entries can't be deleted — disproven by slice 4's check of an
  ended entry.
- `goal_not_empty`: the warning now opens before `setGone(false)` instead of after it. `gone` is already false there, so
  nothing changes — shown by slice 4's "opens once, no error".
- The dev ports stay busy and the browser check can't run — see "Ports". It must run: it's the only proof for the forms.
- iPhone: the hook has no platform code, but VoiceOver announcing a refusal is only checkable there. It goes in the PR's
  test plan for the user.

## Open questions

- Blocking? no — The brief asks for a refusal that keeps the form open on every form, but Actual end, Remove category and
  the delete-goal warning have no such API refusal. — Assumption: a failed connection counts; it takes the same path.
- Blocking? no — ~440 lines is slightly over ~400. — Assumption: one PR, since it's one repeated edit.

## Follow-ups

- `expense.tsx`'s `save()` has no in-flight lock (already in the brief; it gets its own fix).

## Deviations

- The browser check ran once on the finished forms, before the commits, instead of after each slice: no two slices change
  the same form.

## Consolidate

CONSOLIDATE: nothing to reuse or extract beyond the hook itself.

- LEAVE `goal/[goalId].tsx` and `members.tsx`: same lock, but they unlock after a success or can be left during a delete.
- LEAVE the forms' small `run` wrappers: each leaves its screen and words its refusals differently.
