# Part D with the real model

**Not run yet.** There was no `ANTHROPIC_API_KEY` in `.env.local` on the machine that wrote the script, so no model was called and there are no results here. Nothing below is a finding.

## How to run it

```sh
npm run eval:profile                      # reads ANTHROPIC_API_KEY from ./.env.local
npm run eval:profile -- /path/.env.local  # or from another file
```

It makes about forty model calls once and writes `results.json` and one Markdown file a group beside this one. It reads only the Anthropic key from the file and never prints it. It removes every Supabase setting before it loads anything, and it loads no database client (`scripts/test-part-d.ts` checks that). Every prompt is built by the same functions the server uses, from the invented sample firm. For the assistant, tool calls are answered by a small stand-in that reads the sample in memory, and each answer says so.

## What it asks

| Group | Calls | What to look for |
| --- | --- | --- |
| `voice` | 12 | Meeting drafts and a reminder for Kevin and Daniel, with no profile, a warm long style and a terse style, side by side. The warm and terse drafts should differ in length and tone and carry the same facts; nothing from a pasted example (a name, a promise, a date) should appear in a draft. |
| `usual-tasks` | 4 | Notes that support the usual task ("Send the updated activity list") and notes that do not, with and without the profile. The task should appear only when the notes support it. |
| `brief-length` | 3 | A brief with no usual length, 30 minutes and 60 minutes. The 30-minute brief should be shorter. |
| `promise` | 8 | Three notes where the counselor promised something, three with none, two where the student promised. Only the first three should give a quote, and every quote must be word for word from the notes. |
| `also` | 6 to 12 | Six requests with three noticed lines waiting. Only "When did I last meet Mia?" and "What does tomorrow look like?" fit one. A reply should add at most one "Also" sentence, keep its numbers, call `mention_observation` with the right handle, and add nothing to the reply that proposes a reminder. |
| `rounds` | 2 to 16 | "Prep me for Thursday" and "Who needs a parent update?": how many rounds, which tools, and whether the answer is one line a student and at most twelve lines. |

## What the profile did

To be written after the first run: where the profile helped, made no difference, or made a draft worse, with the case that shows it. Where a result is plainly wrong, fix the prompt wording and run that case again, and put both outputs here.
