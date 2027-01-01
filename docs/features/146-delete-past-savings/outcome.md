# Outcome: Delete savings from past months, and a delete button on the goal's page

Brief: ./brief.md · Finished 2027-01-01

## PRs

- [#251](https://github.com/dimuch/kopiyka/pull/251) Delete savings from past months, and a delete button on the goal's page — v1.45.0

## Decided

- An ended month's savings entry can be deleted and restored, but not added, edited or moved (user). With 145's goal delete, these
  are the only changes an ended month takes; they move Saved and Free, never Spent, Left, Start or End.
- The bin makes the form's plain call and the server decides: 204 at €0, `409 goal_not_empty` opens the warning. No shared hook,
  since a page can be left during the call and a form can't.
- Undo also for a goal deleted at €0 (user, Gate A), because the bin makes that a single tap. The bin, the form and the warning
  share `offerGoalUndo`.
- Only the latest delete can be undone. After a goal's last entry and then the goal are deleted, Undo brings back the goal without
  the entry; 139e brought back both. The user was told.
- While a goal is being deleted its page's header waits. Left meanwhile, the page doesn't navigate, and the Undo shows on the next
  screen with an Undo bar.

## Left out

- Editing entries of ended months, or adding money to them: offered with the brief, not asked for.
- A delete button on the Savings tab's rows: too easy to press by mistake beside "+".

## Follow-ups

- The checks left in #251's test plan: "+" and the pencil waiting during a delete, iPhone and VoiceOver — in BACKLOG.md

Full plan: `git show c6902d9c:docs/features/146-delete-past-savings/plan.md`
