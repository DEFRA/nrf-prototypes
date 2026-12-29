# Design history: what changed, and why

We want to see how the design has changed over time, and which changes came from user research. This is how it works and why.

Status: built, and local only. See it at `/tools/history`, linked from the homepage.

## What we do today

- **Mural** holds the story, drawn by hand.
- **"Full versions"**: before a round of research we copy a whole journey folder and change the copy.
- **One-liners** on the homepage cards say what is different.
- **Spreadsheets** hold the findings from each round.

None of these know about each other. A one-liner says "the levy increased page is gone" but not when, what it looked like or who it confused.

## What git can and cannot tell us

Git has every edit to every page since September 2026, when the copy moved into plain files. It is not readable as it stands:

- Messages rarely say why. "Update" and "Updates" are common.
- Several commits often make one change. "When to pay", "Added EDP" and "Added colon" were one afternoon's work on one page.
- Copying a journey into a new folder looks like 30 new pages, and the old history appears to stop.

So the tool tells the story **by page and by day**. A day's commits on a page are one change. A page keeps its story when its journey is copied or its file renamed. An edit undone the same day is not a change.

On 29 December 2026 that turned over 500 commits into about 600 changes on just over 180 pages. It takes a quarter of a second.

**Git knows what, when and who. It does not know why.** That has to come from us, and it is the part worth making easy.

## The model

```
Research round  ->  Finding  ->  Change  ->  Page
"Round 3,           "People did      14 October,     Accept the
 October"            not know when    "when to pay"   levy amount
                     they pay"        added
```

- A **round** is a set of dates and the journeys that were tested.
- A **finding** is something we learned in a round, from the spreadsheet.
- A **change** comes from git. Nobody writes these down.
- A **reason** links a change to a finding, or says what else caused it.

One finding can cause several changes, and a change can answer several findings. A finding with no change is worth seeing too: it is something we heard and have not acted on.

### Reasons

"From research or not" is too blunt. The commit messages already show other causes, such as "NE updates" and "Updates for legal". The reasons are:

| Reason          | Means                                                        |
| --------------- | ------------------------------------------------------------ |
| User research   | a finding from a round. Always names the finding             |
| Policy or legal | Natural England, Defra policy or lawyers asked for it        |
| Content design  | clearer or more consistent words                             |
| Design          | the flow, layout or a component, without a finding behind it |
| Fix             | it was wrong                                                 |
| Not known       | nobody has said. The default, and shown honestly             |

## Looking through it

`/tools/history` shows one journey at a time, as a wall of its screens on any day.

- **Drag the timeline**, or press Play, and the screens change to what they were. Pages changed that day glow.
- **The bars are changes**, coloured by the one question that matters most: user research, another reason, or not known. The exact reason is written under each screen. Five colours were tried first and could not be told apart by everyone.
- **Dashed lines are research rounds.** Stop on one to see what people were shown.
- **Select a screen** to see it full size with the words that changed, the commit messages and why. Confirm or correct Claude's suggestion there. That writes a line to `content/design-history/reasons.yaml`, to commit like any other change.
- **Findings** lists each round's findings with the changes that answer them. The ones with no change linked stand out.
- The address keeps your place, so a link opens the same day and page on another local copy.

### How true the old screens are

The words, options and order are exact, because they come from the commit itself. The layout is drawn with today's templates and code, so a change to those does not show. On 29 December 2026 all 575 past versions of pages opened. 12 of them show words alone, because their template has gone or they are only part of a page.

Mock sign-in pages are left out, as they belong to other services. Each day viewed is unpacked into `.tmp/handoffs`, about 1MB a commit. It is safe to delete.

### Not on the hosted prototype yet

It needs git, and findings are only on the machine that imported them. To put it online, the Publish workflow would have to bake the history in as it does for handoffs, without the findings. That is worth doing once enough reasons are confirmed to be worth sharing.

## Bringing in research

1. **Add the round** and its dates to `content/design-history/rounds.yaml`.
2. **Import its findings** from the spreadsheet, as `.xlsx` or `.csv`:

   ```bash
   npm run research:import -- "Round 3 findings.xlsx" --round r3
   ```

   It works out which columns hold the finding, evidence, page, theme, priority, impact and recommendation, and says which it used. If it guesses wrong, name the column: `--finding "What we saw"`. `--sheet` picks a sheet. Importing again keeps each finding's reference.

3. **Ask Claude to suggest reasons:**

   ```bash
   npm run research:suggest
   ```

   Claude is given what changed, the commit messages and the findings from rounds that had begun by then. It says what changed in one sentence, suggests a reason and names the findings. It can say it does not know. It cannot credit a finding that does not exist, or one from after the change.

4. **Confirm or correct them.** A suggestion is not a reason until a person says so.

New findings make Claude look again at the changes made after that round.

### Keeping people's details safe

- Findings go into `research/`, which git ignores. Only the reference (`r3-04`), the reason and a short note are committed.
- Columns that look like they are about participants are never read: names, emails, quotes, organisations, job titles, recordings.
- Email addresses, phone numbers and postcodes in the text of a finding are taken out.
- **It cannot spot a person's name in the text of a finding.** Check for those.
- **`research:suggest` sends findings to Claude.** Check that is allowed for our research data before using it with real findings.

The cost of this is that findings can only be read on a machine that has imported them. The team can share the spreadsheet as they do now.

### First results

With no findings to go on, on 29 December 2026 Claude looked at 483 changes. It suggested design for 279, content design for 142, a fix for 25 and policy or legal for 8, and could not tell for 29. It recognised the legal wording added on 12 October and Natural England's edits of 16 October. Some of the design changes will turn out to be research once the findings are in.

With the 23 findings from the second request to use round, it looked again at the 346 changes made since. It linked 10 of them to 6 findings, and was sure of only 1. Three are from 9 October, the day after the findings were shared. The other 17 findings have no change linked to them yet: some will have been acted on in ways Claude missed, and some are still open.

## Rounds instead of copied folders

A copied folder of a journey does two jobs: it keeps what was tested, and it says something changed. Git does both better.

What was tested in a round is **the prototype on the day the round began**. The handoff feature already shows a journey as it was at a past commit, so a round can do the same without a copy. Folders made this way go stale, and work gets done in the wrong one often enough that we built a guard against it.

Keep versions for when two designs must exist side by side, or a journey is truly started again.

## Things to know

- **The repository is public.** Research findings are about people. Raw spreadsheets, quotes and anything about a participant must never be committed.
- **Before September 2026** journeys were written as code, not copy files. For those (quote V1 to V6 and the first LPA journeys) the one-liners are the only history.
- **Layout is only partly covered.** A change to a page's template is noted, but showing an old page uses today's templates. Words, options and order are exact.
- **A change is named by page and date**, such as `request-to-use/accept-levy@2026-10-14`, so a reason can point at it in plain text.
