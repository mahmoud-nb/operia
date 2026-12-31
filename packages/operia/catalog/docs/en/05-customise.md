---
title: Customise and automate
order: 5
---
# Customise and automate

## Agents

In *Agent team*, each agent has its own page: mission, instructions, model tier, skills, allowed tools, permissions, performance criteria, tasks, statistics and run history — with, for each run, the reason the agent and the model were chosen.

Changing an agent's behaviour creates a **new version**; the *Versions* tab lets you restore an earlier one.

## Skills

A skill is a self-contained package, in the `SKILL.md` format:

- when to use it;
- the procedure, step by step;
- the quality criteria;
- the expected format, and an example where possible.

The same skill serves several agents. The orchestrator reads the skills' descriptions to choose which one to apply at each step: write them carefully.

## Workflows

A workflow is a standard mission plan, instantiated **without calling the model**: faster, cheaper and more predictable than a plan rebuilt every time. Start one from the conversation or from *Automation*; the plan is presented to you for approval.

**Visual editor.** In *Automation › Workflows*, create a workflow, or open one to change it. The editor shows the flow from top to bottom: launch, parameters, steps, deliverables. Click a block to edit it in the side panel; insert a step with the **+** buttons, reorder the steps by drag and drop (or with the arrows), duplicate or delete them. For each step: the agent, the skill, the instructions, the expected result and why this agent. Each step automatically receives the deliverables of the previous ones.

- **Parameters** are what changes from one launch to the next (a segment, a product, a theme). They are asked at launch and inserted in the texts with one click.
- **Live checks**: missing agent or instructions, unknown parameter, disabled agent or skill… Errors block the save; warnings point out what to check.
- **Preview**: the plan as it will be proposed, with sample values.
- **Launch**: by hand, by the orchestrator (which sees your workflows), or by an automation added from the editor (an event or a schedule).
- **Execution control**: a step can wait for your approval before it starts. The mission then pauses: you review the deliverables so far, then continue (with an instruction for the next steps if needed) or stop it. A step can also run only under a condition, depending on a parameter (decided at launch) or on the results of the previous steps (checked by the orchestrator just before the step). In the flow, the pause shows on the link before the step, and a conditional step has a dashed outline.
- **Describe it to the orchestrator**: write in a sentence what the workflow should achieve; the orchestrator drafts the steps with your agents, and you adjust them before saving.

A catalogue workflow you change becomes your own version, with the same identifier: the automations that launch it keep working, and you can go back to the catalogue version at any time. You can also duplicate a workflow, hide it (it is no longer proposed or launched) or delete the ones you created.

## Routines

*A routine shared by several businesses requires a Pro or Agency licence, and so does reading results through connectors: see “Licence and plans”.*

A routine chains several steps at a set rhythm: on demand, every day, every week or every month. Start from a template (content of the week, prospecting, follow-ups, competitor watch, client report of the month), compose your own in *Automations › Routines*, or ask the orchestrator: “Every Monday, find a topical subject and write two posts”.

| Step | What happens |
|---|---|
| Targeted research, prospects, other work | An agent does the work and passes its result to the next step. |
| Emails, posts | An agent writes; each item waits for your go-ahead in *Approve and publish*. |
| Workflow | All the steps of an existing workflow. |
| Read the results | Operia reads the reactions and replies in your connectors. |
| Client report | Operia prepares the report for the period, without calling the AI model. |

- **For whom**: a single business, a selection, or every active business. A global routine makes a separate run in each one, with its own memory, agents and budget. At most two businesses move forward at the same time; the others wait their turn.
- **Under your control**: a routine is always created switched off. Turning it on means accepting that it uses tokens on every run. Nothing is sent or published without your approval, and a step can wait for your go-ahead or depend on a condition.
- **No pile-up**: while a run is not finished, the next one does not start. Operia must be open at the planned time; if the computer was off, the routine catches up only once at the next start.
- **No repetition**: each run knows the previous ones, so that it does not suggest the same subject twice.

## Rules

A rule (or “hook”) links an event to an action, without calling the AI model.

| Event | Action |
|---|---|
| Business created | Analyse the context |
| New product added | Propose a marketing analysis |
| Prospect discovered | Trigger its qualification |
| Content approved | Allow its publication |
| Task completed | Refresh the action plan |
| Incomplete context | Alert the user |
| Every week | Prepare the weekly report |

You can disable a rule, create others, and set the day and time of scheduled rules.

## Advice

The *Advice* page flags what deserves your attention: missing information, opportunity, risk, agent to improve, unusual cost, repetitive task to automate. Routine detection is deterministic and free. Each piece of advice says **why** it exists, proposes an action, and closes itself when its cause disappears. The on-demand *strategic review* uses the model.

## Budget per client

*Requires a Pro or Agency licence: see “Licence and plans”.*

Each business can have its own monthly budget, in *Activity log › Costs and budget*. It covers the estimated cost of AI models, in dollars as providers charge it, and starts again from zero on the first of the month.

- A **warning** comes at 80% of the budget, or at the threshold you choose.
- At the limit, **the agents of that business stop**; those of the other businesses carry on. A mission in progress pauses without losing anything and resumes when you raise the budget, or the following month. The agent at work when the limit is reached finishes its answer, so spending can go slightly over.
- You can choose to be **warned only**.
- A model without a known price counts as zero: the page points it out, with the link to enter its price.
- DeepSeek charges half outside its peak hours: Operia takes this into account.

## Credit with your providers

The same page, and *Settings › Models*, show what is left on your account with each AI provider. This credit is shared by all the provider's models and all your businesses.

- **DeepSeek** and **OpenRouter** share their balance: Operia reads it with your key, at most once every five minutes. With OpenRouter, an ordinary key only gives what is left of its own limit, if it has one.
- The **other providers** do not allow it with a key: enter the balance shown on their site, and Operia then subtracts the estimated cost of its calls. A call made outside Operia is therefore not counted.
- A warning appears when the credit covers less than your last seven days.

## Reports for your clients

*Exporting to PDF requires a Pro or Agency licence, and adding your branding an Agency licence: see “Licence and plans”.*

*Reports* sums up a period in a document you can send: key figures compared with the previous period, work done, posts and their results, emails, prospects, goals, next steps. Everything comes from what is recorded in Operia: no AI model is called and no figure is made up.

Review the summary and the next steps, choose the sections, then export to PDF. Decisions and the cost of models are hidden at first, because they concern you more than your client. “Refresh the figures” keeps the texts you edited. The export uses Edge or Chrome, already installed on your computer: the document goes through no service. Without either, use the browser's print function.

**With your branding.** *Reports › Logo and colour* adds your agency's logo, name, colour and contact details; the mention of Operia then disappears from the document. The preview updates as you type. The branding is the same for every business and also applies to reports already created, without touching their figures or texts: a PDF you have already sent does not change. In a team, only an administrator can edit it.

- **Logo**: PNG, JPEG, WebP or SVG, on a transparent or white background. A large image is reduced automatically.
- **Colour**: used for the line and the bars. If it is very light, Operia darkens it in texts so that they stay readable.

## Costs

The *Activity log* details each piece of work: agent, skill, model, tokens, estimated cost. To reduce spending: put agents on the "Balanced" or "Fast" tier when quality holds, prefer workflows to tailored plans, and keep scheduled rules you do not use disabled.

Each model has one price, whatever the tier it is used for: a higher tier costs more per run because it thinks longer, not because the price changes. Every price shows its source: the **Operia catalogue** (checked on the provider's official page), **OpenRouter** (public catalogue, applied only on an exact name match, to verify), **entered by you** (never overwritten) or **local model** (free). "Test and discover the models" also refreshes the prices; when a price you entered differs from the reference, Operia only points it out. The **Model comparison** tab puts side by side prices, the cost of a typical run in your workspace and what was observed in the activity log (cost, duration, failures, ratings).
