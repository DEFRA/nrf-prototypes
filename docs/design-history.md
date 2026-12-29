# Design history: what changed, and why

We want to see how the design has changed over time, and which changes came from user research. This is how it works and why.

Status: reading git, importing findings and suggesting reasons are built. The view itself comes next.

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
