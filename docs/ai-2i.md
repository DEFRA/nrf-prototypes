# AI 2I: a second pair of eyes on the copy

In Whitehall a "2i" is the check a second person gives a page before it goes live. AI 2I does that for the prototype's copy. It reads what changed and lists what looks wrong, and a person decides what to do about it.

Status: built. The watcher that reads each push is off until someone turns it on.

## What we learned from doing it by hand

On 10 December 2026 Claude read every page of the latest journeys once, by request. Three things from that shaped this design.

1. **There were two kinds of finding.** Some were mechanical: "liabilty", "a instalment", "Habitat Regulations". Others needed someone to understand the page: an error message about accepting an amount, on a page that asks about payment terms. The first kind does not need AI.
2. **Many of the best findings were about two pages, not one.** The same sentence had been edited on one page and not on the others. Nobody reading a single page can see that.
3. **An answer had nowhere to go.** We decided that "(plus VAT)" is right, and the only place to record it was a comment in one file. The next check would have asked again.

## How it works

### Pass 1: house checks

Instant, free, no AI, and the same answer every time.

| Check          | Finds                                                                         |
| -------------- | ----------------------------------------------------------------------------- |
| Spelling       | words not in the British English dictionary                                   |
| Repeated word  | "the the"                                                                     |
| A or an        | "a instalment"; knows "a user", "an hour" and "an NRL reference"              |
| House style    | wording we have settled on, from `content/2i/house-style.yaml`                |
| Open block     | a `:::` block that is never closed, which swallows the rest of the page       |
| Borrowed error | an error message shared with another page that does not fit the question here |
| Drifted        | a sentence almost the same as one on other pages, with one or two words out   |

"Drifted" is the most useful. On its first run it found that the quote email says the quote "does not commit you to pay" while other pages say it "will not", in the same sentence about section 72 of the Act. That was missed in the December read.

### Pass 2: Claude reads the page

For what needs judgement: grammar, sentences that are unclear or cut off, a title that does not match its heading, a page that refers to an email nobody has mentioned. Claude gets the house style, the decisions and what pass 1 already found, so it does not repeat them. Every finding must quote the page word for word, and one whose quote is not on the page is thrown away.

It uses the Claude account signed in on that machine. Claude gets the text only: it has no tools, cannot open or change files, and its answer has a fixed shape. It reads only pages that have changed since it last looked.

#### How good is it?

We gave both passes the copy as it was just before the December read, and compared them with the 36 findings in that report.

|                                 | Found    |
| ------------------------------- | -------- |
| House checks                    | 9 of 36  |
| Claude                          | 25 of 36 |
| The two together                | 34 of 36 |
| Findings with an invented quote | 0        |

The two it missed were small: "5mg/l" beside "27 mg/l", and a missing full stop. Claude also raised about 25 that the December read had not, such as a start page that says people must upload a boundary file when they can also draw one. Reading everything takes two to three minutes.

This is one run on one day. Claude does not say exactly the same thing twice: when it read the December 29 copy it did notice "5mg/l". It is sometimes wrong, and some of its suggestions are a matter of opinion. It marks the same wording "fix" on one page and "consider" on another. That is why it only advises.

### Decisions

"Leave as it is" is saved in `content/2i/decisions.yaml` with a reason, and applies to everyone. It is about the wording, not the line number. If the words change, the decision lapses and the page is checked afresh.

## Principles

- **It advises and never blocks.** It cannot stop a push or change copy by itself. The words belong to the content designer.
- **"Fix" and "consider" are different.** Fix means wrong. Consider means someone should look, and "leave it" is a good answer.
- **Few findings, or nobody reads them.** The first version of pass 1 raised 104 findings; tuning brought it to 31. A noisy check is worse than none.
- **Teaching it is editing a list.** House style is a plain file the content designer owns.

## Where it should run

| Option                                | For                                             | Against                                                               |
| ------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------- |
| On the content designer's machine     | Feedback before pushing                         | Claude is not set up there, and it is one more thing to install       |
| On the interaction designer's machine | Works today, nothing to approve                 | Only while that machine is awake; the results still have to be shared |
| In the cloud, on GitHub, after a push | Always on; feedback arrives where the push went | Needs an Anthropic API key added to a Defra repository, so approval   |

**Decided on 29 December 2026:** the interaction designer's machine, which is always on.

- Pass 1 needs no key, so it runs on anyone's local copy, including the content designer's before pushing.
- Pass 2 runs on the interaction designer's machine: a watcher checks GitHub for pushes that change copy. The findings are shared with **Copy this list** for now.
- The cloud stays the better long-term home, because it does not depend on one person. It needs an approved key. The repository is public, so comments on a push would be public too.

### Reading each push

```bash
npm run 2i:watch -- on       # check GitHub every 5 minutes, from now on
npm run 2i:watch -- off      # stop
npm run 2i:watch -- status   # is it on, and when did it last look
npm run 2i:watch -- now      # look once
npm run 2i:watch -- slack    # send a test message to Slack
```

Or have a scheduled task in Claude Desktop run `npm run 2i:watch -- now` every hour, so each check is a chat to reply to. Use one or the other: this is how it runs now, with the watcher off.

When copy is pushed to `main`, the watcher reads the pages that changed, sends a Mac notification and lists what it found at `/tools/2i/pushes`.

- **It only fetches.** It reads the pages as pushed, from a temporary copy. It does not pull, change files or write to GitHub.
- **New is separate from old.** What the push introduced comes first, and is what **Copy this list** copies. Anything already on those pages is folded away, so a one-word fix does not come back with twenty old findings.
- **It looks after itself.** It starts again after a restart and catches up after sleep. If Claude cannot be reached it keeps trying for about two hours, then saves the house checks alone.
- **It uses the Claude account signed in on that Mac**, for anyone's push that changes copy.

In a replay of the pushes since 10 December it read 24 pages in 20 seconds (most were already read) and raised 3 new things among 29. One was real drift we had caused ourselves: the LPA sign in page says "one-time passcode" and the next page now says "verification code".

### Telling a Slack channel

When a push brings something new to look at, it can be posted to a Slack channel: the words, what is wrong, the suggestion and a link to the page. A push with nothing new posts nothing.

1. Go to <https://api.slack.com/apps>, choose **Create New App**, then **From scratch**. Name it "AI 2I" and pick the workspace.
2. Open **Incoming Webhooks** and turn it on.
3. Choose **Add New Webhook to Workspace**, pick the channel and allow it. Some workspaces ask an admin to approve this.
4. Copy the webhook URL into `.env` as `AI_2I_SLACK_WEBHOOK=`.
5. Run `npm run 2i:watch -- slack` to send a test message, followed by the last push that had something to look at.

Anyone with the webhook URL can post to that channel, so it stays in `.env` and is never committed.

## Using it

Open `/tools/2i` on a local copy of the prototype, or follow **AI 2I** from the homepage. It is not on the hosted prototype, because "Leave as it is" writes to a file that someone then commits.

- Findings with the same words are gathered into one, with every page they are on.
- Each page link opens the page with the words highlighted.
- Where wording has drifted, the words that differ are marked.
- **Leave as it is** needs a reason. If the words are on several pages it settles them all. **Check again** takes it back.

Or from the command line:

```bash
npm run 2i                      # every page of the latest journeys
npm run 2i -- --since <commit>  # only pages changed since a commit
npm run 2i -- --mocks           # the sign-in mocks as well
npm run 2i -- --claude          # Claude reads what has changed since it last looked
```

The One Login, Government Gateway and Defra ID mocks are left out by default. Their words are copied from real services, mistakes included.
