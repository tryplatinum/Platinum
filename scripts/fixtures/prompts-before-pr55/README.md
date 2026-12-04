# Prompts as they were before PR 55

`scripts/test-part-d.ts` checks that a counselor with an empty profile gets every AI prompt exactly as it was before PR 55 ("an assistant that knows its counselor"). It compares today's prompts with these files, not with today's code run twice.

- `inputs.json`: one valid request for each AI feature that existed before PR 55, built from the invented sample firm, and the assistant prompt's inputs. Made by `make-inputs.ts` and then frozen, so it does not move with today's date.
- `golden.json`: what each prompt builder produced for those inputs at `604bf9f`, the merge before PR 55. Made by `make-golden.ts` against a copy of that code:

```sh
mkdir .old && git archive 604bf9f server shared src | tar -x -C .old
OLD=.old node --import tsx scripts/fixtures/prompts-before-pr55/make-golden.ts
rm -r .old
```

The assistant's own prompt is expected to differ from the golden by exactly the two rules PR 55 loosened (reply length, and tool rounds for a request that spans students). The check asserts that difference and nothing more.

Everyone in these files is invented.
