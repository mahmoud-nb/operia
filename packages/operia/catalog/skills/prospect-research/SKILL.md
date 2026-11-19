---
name: prospect-research
title: Prospect research
description: Find and rank organisations likely to buy the offer, based on the target segments and verifiable signals.
category: sales
tools: web_search, web_fetch, entity_save
---
## When to use it
To build a list of prospects for a given segment, or to test interest in a new segment.

## Procedure
1. **Frame**: target segment, geographic area, expected number of prospects (10 by default). Use the ideal customer definition from the memory.
2. **Define the signals** of a good prospect for this offer: sector, size, technology used, recent event (fundraising, hiring, redesign), visible problem.
3. **Search** with crossed queries: "sector + signal", business directories, competitors' "customers" pages, rankings, communities.
4. **Check** each organisation on its own website: it exists, it matches the segment, the signal is real.
5. **Score** out of 100: segment fit (40), intensity of the need (40), accessibility (20).
6. **Save** each selected prospect: `entity_save` type `prospect`, data = { website, sector, size, score, signals, source }.

## Quality criteria
- Each prospect has at least two verifiable signals, with their source.
- No invented contact, email or figure.
- The ranking shows where to start.

## Expected format
Table sorted by score: Organisation · Website · Why it · Signals · Score. Then three lines: lessons about the segment, neighbouring segments to explore, recommended next action.
