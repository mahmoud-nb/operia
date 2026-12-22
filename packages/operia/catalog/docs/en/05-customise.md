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

## Costs

*History and costs* details each piece of work: agent, skill, model, tokens, estimated cost. To reduce spending: put agents on the "Balanced" or "Fast" tier when quality holds, prefer workflows to tailored plans, and keep scheduled rules you do not use disabled.

Each model has one price, whatever the tier it is used for: a higher tier costs more per run because it thinks longer, not because the price changes. Every price shows its source: the **Operia catalogue** (checked on the provider's official page), **OpenRouter** (public catalogue, applied only on an exact name match, to verify), **entered by you** (never overwritten) or **local model** (free). "Test and discover the models" also refreshes the prices; when a price you entered differs from the reference, Operia only points it out. The **Model comparison** tab puts side by side prices, the cost of a typical run in your workspace and what was observed in the activity log (cost, duration, failures, ratings).
