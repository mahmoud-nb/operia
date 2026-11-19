---
name: lead-qualification
title: Lead qualification
description: Assess whether a prospect deserves a sales effort, based on its fit with the offer, its need and its ability to buy.
category: sales
tools: memory_search, entity_save
---
## When to use it
As soon as a prospect enters the memory, before preparing a first contact.

## Procedure
Assess four dimensions, each scored from 0 to 25:
1. **Fit** — does the prospect belong to a target segment?
2. **Need** — does it visibly have the problem the offer solves? Which clues?
3. **Capacity** — size, likely budget, maturity: can it buy this offer at this price?
4. **Timing** — is there a current trigger (project, change, news)?

Total out of 100: 70 and above = priority · 40 to 69 = nurture · below 40 = set aside for now.

Update the entity: `entity_save` with data = { score, qualification, reasons, next_action }.

## Quality criteria
- Every score is justified by a fact, not an impression.
- Missing information is listed: it becomes the questions of the first conversation.
- The recommendation is clear-cut.

## Expected format
Short profile: one-line verdict, table of the four dimensions, missing information, next action.
