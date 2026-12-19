<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/standpipe-logo-on-dark.svg">
    <img src="assets/brand/standpipe-logo.svg" alt="Standpipe" width="300">
  </picture>
</p>

<p align="center"><b>Your HubSpot data, live in the spreadsheet you already trust.</b><br>A free script for Google Sheets that keeps deals, contacts, companies and tickets in your sheet on a schedule, so your forecast and pipeline review are never out of date.</p>

<p align="center">
  <a href="#install-it"><b>Install it</b></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#what-the-permissions-mean">What the permissions mean</a> ·
  <a href="https://amancollective.github.io/standpipe/">Website</a>
</p>

![A Google Sheet with HubSpot deals in columns A to F, refreshed every hour, and the user's own weighted-amount formula in column G](docs/example.png)

## What it does

Your best sales thinking happens in a spreadsheet, but the data in it is only as fresh as your last export. So every meeting starts with "these numbers are from Tuesday".

Standpipe fills a tab with HubSpot records and refreshes it on its own. Your formulas, pivots and charts keep working on current numbers.

- **Deals, contacts, companies and tickets,** with the fields you choose and up to three conditions, like "deal stage is not Closed lost".
- **Readable values:** owner names instead of IDs, pipeline and stage names, picklist labels. Numbers are numbers and dates are dates, so `SUMIF` and pivot tables just work.
- **A link to every record** in HubSpot, in the first column.
- **Every hour or every day,** after a time you choose, or only when you press **Sync now**.
- **A status tab** that shows when each sync last ran and how it went.
- **Read only.** Standpipe never changes anything in HubSpot.
- **No server and no subscription.** It runs inside your Google Sheet, under your Google account.

## How it works

Each **sync** fills one tab from one kind of HubSpot record. It writes a header row and one row per record, starting at column A.

Your own work stays put. Each time a sync runs, Standpipe clears only the block it filled last time and writes the new one in its place. Formulas in other tabs, or in columns to the right of its table, aren't touched. If your formulas work row by row (like `=D2*0.5`), keep them to the right of the table; if they look things up (like `SUMIF` or `XLOOKUP`), a separate tab is tidiest.

Text from HubSpot that starts with `=`, `+`, `-` or `@` is written as plain text, so nothing in your CRM can run as a spreadsheet formula.

## Install it

It takes about five minutes. You need to be able to create a private app in HubSpot (a super admin can) and edit the Google Sheet.

### 1. Make a HubSpot private app

1. In HubSpot, open **Settings** and search for **Private apps**. Create one called "Standpipe".
2. Under **Scopes**, tick the read scopes for what you'll sync. Standpipe only reads, so don't add any write scopes.

   | To sync | Scopes |
   | --- | --- |
   | Deals | `crm.objects.deals.read`, `crm.schemas.deals.read` |
   | Contacts | `crm.objects.contacts.read`, `crm.schemas.contacts.read` |
   | Companies | `crm.objects.companies.read`, `crm.schemas.companies.read` |
   | Tickets | `tickets` |
   | Owner names | `crm.objects.owners.read` |

3. Create the app and copy its **access token**. It starts with `pat-`.

If a scope is missing, Standpipe tells you which one to add.

### 2. Add Standpipe to your sheet

1. Open the Google Sheet and choose **Extensions**, then **Apps Script**.
2. Replace everything in `Code.gs` with the contents of [`apps-script/Standpipe.gs`](apps-script/Standpipe.gs).
3. Click the **+** next to **Files**, choose **HTML**, and name it `Sidebar`. Replace its contents with [`apps-script/Sidebar.html`](apps-script/Sidebar.html).
4. Press **Save**, then close the Apps Script tab and reload the sheet.

### 3. Connect and add a sync

1. In the sheet, choose **Standpipe**, then **Set up and syncs**.
2. Google asks you to allow access. See [what the permissions mean](#what-the-permissions-mean) below.
3. Paste the token and press **Connect**.
4. Press **Add a sync**. Choose deals, contacts, companies or tickets, tick the fields (the common ones are ticked for you), name the tab and pick a schedule. **Save and sync now** fills the tab straight away.

Scheduled syncs run from an hourly trigger that Standpipe sets up under your Google account. They keep running when the sheet is closed.

## What the permissions mean

Because this script is your own copy and not an app published by Google, Google shows a warning the first time: **"Google hasn't verified this app"**. Choose **Advanced**, then **Go to (your project's name)**. Then it asks to:

- **See, edit, create and delete only the spreadsheets you use this app with**, to write the tabs in this one sheet.
- **Connect to an external service**, to read from HubSpot's API. It talks to nothing else.
- **Allow this application to run when you are not present**, for the hourly trigger.
- **Display and run third-party web content in prompts and sidebars**, for the setup sidebar.

The token is kept in the sheet's document properties. Anyone who can edit the sheet can open its Apps Script and read it, which is why the private app should only have read scopes. To disconnect, choose **Change token** in the sidebar, and delete the private app in HubSpot.

## Limits

- **HubSpot search stops at 10,000 records.** A sync with conditions uses search, so it gets at most 10,000 rows; the status tab says when that happens. A sync with no conditions lists every record.
- **Apps Script runs for up to 6 minutes at a time,** and Google caps how much triggered time a day an account gets. Tens of thousands of rows a sync is usually fine. If a very large sync stops, split it with conditions.
- **Only HubSpot for now.** The HubSpot code is in `src/hubspot.js`; a pull request adding another CRM is welcome.

## Making changes

The code you paste into Apps Script is built from the files in `src/`. To change it, edit `src/`, then run:

```bash
npm test                   # tests run the script in Node with a pretend Google and HubSpot
node scripts/build.mjs      # rebuilds apps-script/
```

If you use [clasp](https://github.com/google/clasp), `apps-script/` is ready to push as it is, with an `appsscript.json` listing exactly the permissions above.

## Want help?

Standpipe is made by **Aman Dudeja**. If you'd like it set up for your forecast and pipeline sheets, or reporting built for your team, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Standpipe is released under the [MIT licence](LICENSE). You can use it, change it and share it, including in work for clients, as long as the licence notice stays with the code. We chose MIT so anyone can paste it into a sheet without thinking twice.

The fonts on the website are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The example deals and people are made up. HubSpot is a trademark of HubSpot, Inc., and Google Sheets of Google LLC; Standpipe isn't made or endorsed by either. The Standpipe name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
