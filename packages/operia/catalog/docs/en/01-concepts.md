---
title: The pillars of Operia
order: 1
---
# The pillars of Operia

Operia is the operating system for your business: an orchestrator that understands your requests, plans the work and hands it to specialised agents, all from a shared memory of your company.

| Pillar | Role |
|---|---|
| **Orchestrator** | Understand · Plan · Delegate · Check · Learn. Your single point of contact. |
| **Agents** | Specialists by trade, grouped into six departments. |
| **Skills** | Reusable know-how: procedure, quality criteria, expected format. |
| **Connectors** | External services, in a central catalogue built on MCP. |
| **Routines** | Chains of steps that come back every week or every month, for one business or for all of them. |
| **Rules** | Automations without AI (“hooks”): an event triggers an action. |
| **Memory** | Your company's knowledge: Markdown documents and an entity graph. |
| **Governance** | Permissions by level and human approval of external actions. |

## How a request flows

1. You write to the orchestrator: "I want to find new customers".
2. It reads the memory, then **proposes a plan**: steps, each assigned to an agent, with the reason for that choice.
3. You **approve** it (or remove steps). Nothing starts before that.
4. The agents work one after the other; each receives the deliverables of the previous ones.
5. The orchestrator **checks the quality** of each step, consolidates and gives you a summary.
6. Whatever must leave the system (post, email…) waits in **Approve and publish**.

## Where to find what

| You want to… | Open |
|---|---|
| See where your business stands, follow your goals | **Dashboard** |
| Hand over some work, ask a question | **Orchestrator** |
| Review, approve, publish, note the results | **Approve and publish** |
| Know what to do now and next | **Action plan** |
| Discover an opportunity or something to fix | **Advice** |
| Follow your prospects and get back to them | **Sales pipeline** |
| Correct what Operia knows about you: offer, prices, competitors | **My business** |
| Set up the agents and what links them to your tools | **Agent team**, **Automations**, **Connectors** |
| Show a client what has been done, export a PDF | **Reports** |
| Make work come back every week or month | **Automations** › Routines |
| Follow the missions, find finished work, see an error | **Activity centre** |
| Know who did what and at what cost, set a budget, record a decision | **Activity log** |
| Choose the language, the AI models and their keys | **Settings**, at the bottom of the menu |

- A **blue number** counts what is waiting for an answer from you. Together they add up to the number on the **To do** button.
- A **grey number** counts what you can look at whenever you like: open tasks and advice.
- **Search** (Ctrl K, or ⌘ K on Mac) understands everyday words: “price”, “publish”, “results”, “budget”…
- The **Help** button explains the open page and leads to this documentation, which the book icon next to the search also opens.

## Searching the memory

Everything the business knows is indexed as excerpts: memory documents (by heading), entities, analysed sources, past mission deliverables and decisions. The index updates itself after every change, and only modified excerpts are processed again.

Search is **hybrid**: it combines meaning (vectors, or *embeddings*) and keywords (exact terms such as names and references). Agents use it through `memory_search`, and each agent automatically receives the excerpts most relevant to its task — for example a deliverable produced three weeks earlier.

The embedding model is chosen in *Settings › Models*. By default Operia uses the first available provider that offers one: OpenAI, Gemini, Mistral, a local Ollama model (`ollama pull bge-m3`), or **Voyage AI**, the natural companion to Claude, which has no embeddings API. Without any of them, search stays available but only matches keywords.

## Agents and their model tiers

An agent does not name a specific model but a **tier**:

- **Reasoning** — planning, strategy, trade-offs.
- **Balanced** — writing, analysis, research.
- **Fast** — sorting, extraction, repetitive tasks.

In *Settings › Models*, you choose how Operia picks the model of each tier:

- **Quality first** — the best model of the tier, whatever the price.
- **Balanced** (recommended) — the cheapest model that has proven itself: good ratings from you and the orchestrator, few failures. A new model is judged on its first results.
- **Economy** — free and local models first, then the cheapest ones.

You can still pin a model to a tier, or set one on an agent. Two options make the work more reliable: **automatic fallback** (if a provider fails, the next model takes over the run) and **redoing weak steps** (a mission step scored low by the orchestrator is redone once with a more powerful model). Each run records which model worked and why; the advice points out possible savings and unstable providers.

**Real results** also count (option on by default). Each post, email or web page is compared with your own average for the same type of content and channel: a model whose contents get clearly more replies, contacts, engagement or clicks is preferred (in *Balanced*, up to three times the cost of the cheapest one), and a model clearly below average goes after the others. Operia only concludes after at least 10 comparable results, with a gap of at least 20% that is statistically probable. A generated contact always counts as a success, a figure that was not recorded is not a failure, and simulated results are ignored. Until then the results are shown as "being measured" and change nothing. The reason for each choice says so, and the advice warns you when a better model is not used or a pinned model does worse.

## Goals and indicators

The dashboard follows the business goals and indicators **without manual updates** for everything Operia sees itself: customers won, prospects found, qualified or contacted, meetings, emails sent, posts published, email reply rate, engagement per post, closing rate. These measures come from the follow-up of prospects and from the results you record.

- An **indicator** is either measured automatically (over the last 7, 30 or 90 days, compared with the previous period) or **entered**: revenue, MRR, average order value… You enter it on the *Dashboard*, give it to the orchestrator in the conversation ("Revenue for November: 12,400"), or let an assistant connected through MCP record it.
- A **goal** is linked to a measure or an indicator, with a numeric target and a due date. Operia proposes the link from the wording of the goal; you confirm or change it. Progress updates on its own, a mark shows the expected pace, and the advice warns you when a goal falls behind, with the action that feeds it (finding prospects, a content week, the pipeline).
- When a goal is achieved, the `goal.achieved` event can trigger an automation.

## A tool that improves

- You rate deliverables; the orchestrator also scores each step.
- When an agent gets average results, a piece of advice proposes to **revise its instructions**.
- The revision is written by the orchestrator, **approved by you**, and versioned: one click is enough to roll back.
- Nothing changes on its own in production.
