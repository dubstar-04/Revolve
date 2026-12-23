# Contributing to Revolve

Thank you for helping to improve Revolve.

## Change notes

Every significant fix or feature must include a change note in [site/changes.json](site/changes.json).

- Add the note under the version that will ship the change.
- Keep versions newest first. The first entry sets the Revolve version.
- Write short, user-facing notes. They appear in the What's new window.

## User interface

All interface elements must use the common base elements and CSS.

- Build windows from the shared dialog classes: `app-dialog`, `panel-dialog`, `dialog-header` and `dialog-body`.
- Reuse existing controls, panels and styles before adding new ones.
- Do not add one-off styles that duplicate a shared element.

## Tests

All changes must include tests.

- Add or update tests for the behaviour you change.
- Add a regression test for each fix.
- Run the tests before opening a pull request:

```sh
node --test tests/*.test.mjs
```
