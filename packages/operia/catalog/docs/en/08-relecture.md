---
title: Having a client review content
order: 8
---
# Having a client review content

*Requires an Agency licence: see “Licence and plans”.*

A client can read a post or an email before it goes out, without an account and without seeing the rest of Operia. You send them a link; they accept, or ask for a change. **Their answer publishes nothing and approves nothing**: the decision stays yours.

## Sending content

1. In *Approve and publish*, open a pending item and click *Send to client*. To send several, use the *Client review* button at the top of the page.
2. Enter the client's name, the name to show on your side and how long the link lasts: 7, 14, 30 or 90 days.
3. Copy the link, or the message already written, and pass it on with your usual email or chat: **Operia sends nothing**.

Only pending posts and emails can be sent. Internal decisions, connector actions and system changes stay with you.

## What the client sees

A simple page, in the working language of the business, readable on a phone. It shows the title, the channel, the recipient and the text of the items you chose. The agents' notes, the checks and the orchestrator's opinion are not on it.

For each item, they click *Accept* or *Ask for a change*, with a comment. They can change their mind as long as you have not decided.

## Following the answers

Each pending item says where it stands: sent, opened, accepted or to change. Until the client has answered, the dashboard guide no longer suggests approving it; as soon as they answer, the item comes first.

- **They accept**: the exact text they read is kept, with the date. If the text changes afterwards, Operia says so and you can go back to the one they accepted.
- **They ask for a change**: their comment is already copied into the correction request to the agent. The new version comes back to you first; it only reaches the client if you click *Send to client*, through the same link.
- **You edit the text yourself**: save it; the client finds it at the same address and has to answer again.

Approving before their answer, or despite their comment, remains possible: Operia simply asks you to confirm.

## Giving the links an address

Without any setting, a link only opens on the computer where Operia is installed. This is useful to see the page, or to enter an answer received by phone: it is then marked “entered on this computer”.

For a client to open the link from their own place, you need a **public HTTPS address that only opens the review page**:

1. Choose a name, for example `review.myagency.com`, that leads to the machine running Operia.
2. On that machine, the web server only passes this page on. With Caddy:

```
review.myagency.com {
  handle /review {
    reverse_proxy 127.0.0.1:4747
  }
  handle {
    respond 404
  }
}
```

3. Save `https://review.myagency.com` in *Settings › Team › Client address*. Team mode does not have to be on.

This address must be different from the team's. Operia also refuses everything there except the review page: neither the interface, nor the data, nor the assistants answer. If you enter no address and team mode has one, links use the team address: they then only open inside your network.

Your machine has to stay on while links are in use.

## How links are protected

- The link works as a key: **anyone who has it can read this content and answer**. Send it to one person only.
- *Withdraw link* closes it at once. Answers already received are kept.
- The code comes after the `#` sign: neither web servers nor link previews in messaging apps record it.
- The database only holds a fingerprint and an encrypted version of the code. After copying the database to another installation, links already sent still open, but you need to create a new one to copy it again.

Creating, copying and withdrawing a link requires the manager role; entering the address, the administrator role.
