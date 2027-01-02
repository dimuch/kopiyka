# One submit hook for the modal forms

Type: chore

## Why

Seven forms each write the same submit steps by hand: ignore a second press while one is in flight, mark the form busy,
clear the error, run the action, and on a refusal show its text, lock the form when trying again can't help, and
unlock it otherwise. The 2026-11 roadmap left "a generic busy/action hook" alone when there were fewer copies; the
savings forms (139, 145) have added three since.

| Form                    | Where                         |
| ----------------------- | ----------------------------- |
| Actual end              | `app/actual-end.tsx`          |
| Income item             | `app/income-item.tsx`         |
| Savings entry           | `app/savings-entry.tsx`       |
| Savings goal            | `app/goal-form.tsx`           |
| Category (add and edit) | `components/CategoryForm.tsx` |
| Remove category         | `app/delete-category.tsx`     |
| Delete goal             | `app/delete-goal.tsx`         |

## What

- One hook that owns the in-flight lock, `busy`, the error and `gone` for a form, and runs an action through them.
- Each form keeps its own refusal texts, its own rule for when it is `gone`, and its own way of leaving.
- The lock's reason is explained once, in the hook, instead of in seven comments.

## Acceptance criteria

- [ ] The seven forms above use the hook; none of them declares its own `inFlight` ref
- [ ] Each form's checks, refusal texts, `gone` rule, navigation and Undo offer are unchanged, and a successful action
      still leaves the form locked while the screen closes
- [ ] A goal that still has money still opens the delete warning instead of showing an error
- [ ] Web check at 390×844 of each form: a success, a refusal that keeps the form open, one that makes it `gone`, and two
      presses in one tick sending one request
- [ ] `demo-modules.txt` changes only by the new module; `yarn mobile check-builds` passes
- [ ] `find-short-names.sh --diff origin/main` is clean
- [ ] Behaviour unchanged: existing tests pass unmodified
- [ ] Version bumped one patch (conventions §8b) in the root `package.json` and `apps/mobile/app.json`

## Out of scope

- Bug fixes, new behaviour, changed texts or error codes.
- `app/expense.tsx`: its `save()` has no in-flight lock, unlike its `remove()`, so moving it to the hook would change
  behaviour. It gets its own fix.
- `app/goal/[goalId].tsx`, which can be left during a delete, and the forms in `app/members.tsx`, which unlock after a
  success: their steps differ.
- The two-currency amount fields, calls inside JSX and the wider comment clean-up: later PRs.

## Notes

The app has no render tests, so the forms are checked in the browser. If part of the hook can be a pure function, it
gets unit tests.
