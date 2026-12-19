# Contributing to Standpipe

Thanks for helping. Standpipe copies CRM data into spreadsheets people rely on for forecasts and commissions. Changes that keep the numbers right and the setup simple are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install. The code in `src/` is plain JavaScript that runs in Google Apps Script; the tests run it in Node with a pretend Google and HubSpot.

```bash
npm test                  # run the tests
node scripts/build.mjs     # rebuild the apps-script/ files from src/
```

How it fits together:

| Path | What it does |
| --- | --- |
| `src/values.js` | Turns HubSpot values into spreadsheet cells: numbers, dates, labels for picklists, owners and stages. |
| `src/hubspot.js` | Reads from HubSpot's API: records, properties, owners and pipelines, page by page. |
| `src/sync.js` | Builds the table for one sync and decides which syncs are due. |
| `src/sheets.js` | The Google Sheets side: the menu, the sidebar, writing tabs, the status tab and the hourly trigger. |
| `src/Sidebar.html` | The setup sidebar inside Google Sheets. |
| `apps-script/` | The files you paste into Apps Script, built from `src/` by `scripts/build.mjs`. Never edit these by hand. |
| `test/` | Tests using Node's built-in test runner, with a pretend Google and HubSpot. |

## Guidelines

- **Plain Apps Script JavaScript in `src/`:** no imports and no npm packages, because Apps Script runs the files as they are.
- **Rebuild after changing `src/`** with `node scripts/build.mjs`. CI checks the `apps-script/` files match.
- **Never call real Google or HubSpot in tests.** They run against fakes.
- **Only Standpipe's own columns change.** A sync must never touch cells outside the table it owns.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
