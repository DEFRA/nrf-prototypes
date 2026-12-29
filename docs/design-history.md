# Design history: what changed, and why

We want to see how the design has changed over time, and which changes came from user research. This is how it works and why.

Status: the first layer, reading git, is built. Research rounds and reasons, then the view itself, come next.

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

### We no longer need to copy folders

A copied folder does two jobs: it keeps what was tested, and it says something changed. Git does both better.

What was tested in a round is **the prototype on the day the round began**. The handoff feature already shows a journey as it was at a past commit, so a round can do the same without a copy. Folders made this way go stale, and work gets done in the wrong one often enough that we built a guard against it.

Keep versions for when two designs must exist side by side, or a journey is truly started again.

## Things to know

- **The repository is public.** Research findings are about people. Raw spreadsheets, quotes and anything about a participant must never be committed.
- **Before September 2026** journeys were written as code, not copy files. For those (quote V1 to V6 and the first LPA journeys) the one-liners are the only history.
- **Layout is only partly covered.** A change to a page's template is noted, but showing an old page uses today's templates. Words, options and order are exact.
- **A change is named by page and date**, such as `request-to-use/accept-levy@2026-10-14`, so a reason can point at it in plain text.
