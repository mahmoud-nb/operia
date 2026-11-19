---
title: Customise and automate
order: 5
---
# Customise and automate

## Agents

In the *Agent Studio*, each agent has its own page: mission, instructions, model tier, skills, allowed tools, permissions, performance criteria, tasks, statistics and run history — with, for each run, the reason the agent and the model were chosen.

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

## Hooks

A hook links an event to an action, deterministically.

| Event | Action |
|---|---|
| Business created | Analyse the context |
| New product added | Propose a marketing analysis |
| Prospect discovered | Trigger its qualification |
| Content approved | Allow its publication |
| Task completed | Refresh the roadmap |
| Incomplete context | Alert the user |
| Every week | Prepare the weekly report |

You can disable a hook, create others, and set the day and time of scheduled hooks.

## Advice

The Business Advisor flags what deserves your attention: missing information, opportunity, risk, agent to improve, unusual cost, repetitive task to automate. Routine detection is deterministic and free. Each piece of advice says **why** it exists, proposes an action, and closes itself when its cause disappears. The on-demand *strategic review* uses the model.

## Costs

The *Activity log* details each run: agent, skill, model, tokens, estimated cost. To reduce spending: put agents on the "Balanced" or "Fast" tier when quality holds, prefer workflows to tailored plans, and keep scheduled hooks you do not use disabled.

Each model has one price, whatever the tier it is used for: a higher tier costs more per run because it thinks longer, not because the price changes. Every price shows its source: the **Operia catalogue** (checked on the provider's official page), **OpenRouter** (public catalogue, applied only on an exact name match, to verify), **entered by you** (never overwritten) or **local model** (free). "Test and discover the models" also refreshes the prices; when a price you entered differs from the reference, Operia only points it out. The **Model comparison** tab puts side by side prices, the cost of a typical run in your workspace and what was observed in the activity log (cost, duration, failures, ratings).
