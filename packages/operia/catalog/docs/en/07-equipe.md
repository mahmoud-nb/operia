---
title: Working as a team
order: 7
---
# Working as a team

On your own, you do not need any account: Operia opens without a password on your computer. Turn team mode on when other people need to use the same Operia: colleagues, or a client who follows their business. If a client only needs to review content, a link is enough: see *Having a client review content*.

## Turning team mode on

1. Open *Settings › Team* and create your **owner** account: name, email and a password of at least 12 characters.
2. Click *Invite someone*, then choose their role and the businesses they can open.
3. Copy the link shown and pass it on yourself: **Operia does not send any email**. It works once and expires after 7 days. The person uses it to choose a password that nobody else knows.

As soon as team mode is on, every browser already open is signed out, except yours.

## The four roles

Each role includes the rights of the previous one.

| Role | What it can do |
|---|---|
| **Viewer** | Read their businesses. Suits a client who follows progress. |
| **Contributor** | Talk to the orchestrator, launch missions and routines, correct content, keep the memory, tasks and prospects up to date. |
| **Manager** | Approve and publish, set the budget, adjust the agents, rules and routines of their businesses. |
| **Administrator** | Everything: create a business, API keys, connectors, database, updates and team. |

The first three roles only see the businesses you give them: the others appear nowhere, not in search, not in the log. An administrator sees them all. Keys, connector commands and folders of the computer are only shown to administrators.

A routine shared by all businesses is only visible to people who have access to all of them.

**Good to know.** Inside a business, everything is shared: conversations with the orchestrator, missions and content can be read by everyone who has access to it.

## Knowing who did what

*Approve and publish* shows who approved, rejected or asked for a correction. The *Activity centre* and the *Activity log* give the name of the person for each action. *Settings › Team* keeps the changes to the team itself: invitations, roles and departures. The name of a removed person stays in the history.

## Opening Operia from another computer

By default, Operia only answers on the computer where it is installed. For a team, install it on a computer or server that stays on, then give it an **HTTPS address** inside the company network or its VPN.

1. Choose an internal name, for example `operia.myagency.lan`, that points to this machine in the company DNS.
2. On **this same machine**, install a web server that receives visits over HTTPS and passes them to Operia. With Caddy, this file is enough:

```
operia.myagency.lan {
  tls internal
  reverse_proxy 127.0.0.1:4747
}
```

3. Save `https://operia.myagency.lan` in *Settings › Team › Team address*.
4. Create the invitation links **after** this step: they contain the address.

With `tls internal`, Caddy makes its own certificate: install its authority on each computer, or use a certificate from the company. With another web server, pass on the original name (`Host`) and turn buffering off, otherwise the interface no longer updates live.

Operia refuses any address you have not saved, any connection without HTTPS from another computer, and any remote access while team mode is off. We advise against opening it to the internet: there is no two-factor authentication yet. For your clients, use the client address, which only opens one page.

## Passwords and departures

- **Forgotten password**: an administrator opens the person's entry and creates a *link to change password*.
- **The owner forgot theirs**: on the computer where Operia is installed, `operia open` signs them in without a password.
- **Too many attempts**: after 5 errors, you wait 30 seconds, then longer and longer, up to 15 minutes.
- **Departure**: *Remove from the team* signs the person out at once and cuts off the assistant they had connected.
- **Change of role or business**: it applies immediately, without signing in again.

## External assistants

Each person has their own token in *Settings › My account*. The assistant connected with this token only reaches their businesses, with the rights of their role. It can never approve, and what it prepares is recorded under the person's name.

## Going back to solo mode

The owner can turn team mode off from the computer where Operia is installed. Accounts and remote access are deleted; your data and the names in the history are kept.
