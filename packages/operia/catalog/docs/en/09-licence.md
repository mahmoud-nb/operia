---
title: Licence and plans
order: 9
---
# Licence and plans

Operia is free for one person running a single business, their own, with all its agents. To manage clients or several businesses, work with other people, or use the features listed below, you need a **licence key**.

## What each plan includes

| | No key | Pro | Agency |
|---|---|---|---|
| Businesses | 1 | 5 | 25 |
| Accounts, including the owner's | 1 | 1 | 5 |
| Pro features | No | Yes | Yes |
| Agency features | No | No | Yes |

Your licence states your exact numbers, which may differ. A demonstration does not count as a business.

## Features that require a licence key

| Feature | From | Without a key, you can still |
|---|---|---|
| Results read by your connectors | Pro | Enter your results by hand |
| AI budget per client | Pro | Follow the spending, keep or remove a limit already set |
| PDF reports | Pro | Create, view and print your reports |
| Routines shared by several businesses | Pro | Create routines for a single business |
| Accounts and roles for your team | Agency | Work alone, with no account |
| Client review by link | Agency | Leave the links already sent open |
| Reports with your own branding | Agency | Create reports without a logo or colour |

Every other feature is part of the free version.

## What is never limited

- **Simulation.** As long as no real AI model is connected, everything is open: try several businesses, the team and client review before choosing a plan.
- **Your data.** With or without a licence, it stays on your machine. You can always read it, edit it and copy it.

## Installing a licence

1. Open *Settings › Licence*.
2. Paste the content of the `.lic` file you received by email, or choose the file.
3. Click *Install*. The features open straight away, with no restart.

Operia checks the licence on your machine, offline. It is stored in `data/license.json`, in your workspace.

On a server, you can also provide it in the `OPERIA_LICENSE` environment variable. It then takes priority over the screen, which can no longer change it.

## When the licence does not cover everything

- **Too many businesses**: the extra ones can still be viewed and edited by hand, but their agents no longer work. *Settings › Licence* lets you choose which businesses are covered; otherwise, the oldest ones are.
- **Too many accounts**: the owner, then the oldest accounts, keep their rights. The others become read only.
- **A mission was in progress**: it pauses, keeps what is done and resumes once the licence covers the business again.

## Expiry and renewal

Operia warns you 30 days before the licence expires. After that date, everything keeps working for 30 days, to give you time to install the renewal. Then the free version applies; nothing is deleted.

You can install the renewal early: Operia keeps both licences and switches from one to the other on the right date.

To get a licence: licensing@surgeup.org.
