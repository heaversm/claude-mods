---
name: revise
description: Rewrite the user's prompt into a clearer one instead of carrying it out. Use when the user types /revise <prompt>, types /revise alone (revise their previous prompt), or ends a prompt with the marker //r.
---

# Revise my prompt

The user wants a better version of their prompt, not an answer. **Do not carry out the task.** No file edits, no commands that change anything, no answer to the question. Reading files or the conversation to make the rewrite specific is fine.

## Which prompt

- `/revise <text>`: revise `<text>`.
- `/revise` with nothing after it: revise the user's previous message in this conversation.
- A prompt ending in `//r`: revise that prompt, without the marker.

## How to revise

- Keep their intent and scope. Don't add work they didn't ask for, and don't drop anything they asked for.
- Make it specific using what you can see: name the actual files, folders, prototypes, people or pages it refers to, from this conversation and the project. Replace "it", "that", "the page" with the real thing.
- Only put facts in the draft (lengths, counts, file names, dates) that you read or checked just now. Anything else, leave out or mark *(verify)*. A wrong detail in the rewrite gets carried out as if the user said it.
- Say what "done" looks like when the original leaves it open (what to produce, where it goes, what not to change).
- Drop angry or frustrated language: swearing, blame, sarcasm, all-caps, "why can't you just…". Keep the request and any real constraint behind the frustration (e.g. "you broke X again" becomes "don't change X"). Don't mention that you removed it.
- Keep their voice and length roughly, apart from the angry language. A one-line prompt should stay short; don't turn it into a spec.
- If something only they can decide is missing and you can't infer it, don't guess. Put it in the draft as a blank in square brackets, e.g. `[which page: the about page or the fotw.org page?]`, and list those blanks after the draft.

## What to reply with

- The revised prompt in one code block, so it can be copied.
- Below it, one short line per meaningful change (what you made specific, what you added), only if it isn't obvious.
- Any blanks they need to fill, as questions.
- End with: "Say **go** to run this version, or edit it."

If they then say "go" (or "yes", "run it"), carry out the revised prompt as written, with any blanks they've filled.
