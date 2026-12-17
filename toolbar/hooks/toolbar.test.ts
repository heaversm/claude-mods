import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { isStopAsk, parseArgs, replies, stripMarker } from './register'

const m = (role: 'user' | 'assistant', text: string, toolResult = false): SessionMessage => ({
  role, text, toolUses: [], ...(toolResult ? { toolResults: [{ tool_use_id: 'x', text: '', isError: false, result: {} } as never] } : {}),
})

test('a reply is the last text before the person speaks again', async () => {
  const all = replies([
    m('user', 'first question'),
    m('assistant', 'Let me look.'),
    m('user', '', true),
    m('assistant', 'Answer one.'),
    m('user', 'second question'),
    m('assistant', 'Answer two.'),
  ])
  expect(all.length).toBe(2)
  expect(all[0]!.at(-1)).toBe('Answer one.')
  expect(all[1]!.at(-1)).toBe('Answer two.')
})

test('/speak arguments', async () => {
  expect(parseArgs('')).toEqual({ back: 1, sound: {} })
  expect(parseArgs('3 bf_emma 1.2')).toEqual({ back: 3, sound: { engine: 'kokoro', voice: 'bf_emma', speed: 1.2 } })
  expect(parseArgs('2 apple')).toEqual({ back: 2, sound: { engine: 'apple' } })
  expect('error' in parseArgs('louder')).toBe(true)
})

test('the read-aloud marker, typed or dictated', async () => {
  expect(stripMarker('what is it? //s')).toBe('what is it?')
  expect(stripMarker('what is it? //S')).toBe('what is it?')
  expect(stripMarker('what is it? slash slash S.')).toBe('what is it?')
  expect(stripMarker('What is it? Read it aloud.')).toBe('What is it?')
  expect(stripMarker('//s')).toBe('')
  expect(stripMarker('Read aloud')).toBe('')
  expect(stripMarker('how do I read aloud in Safari?')).toBe(undefined)
  expect(stripMarker('path a//sb')).toBe(undefined)
  expect(stripMarker('what is it? /speak')).toBe('what is it?')
  expect(stripMarker('what is it? //Speak.')).toBe('what is it?')
  expect(stripMarker('see src/speak')).toBe(undefined)
  expect(isStopAsk('//Speak stop')).toBe(true)
  expect(isStopAsk('//s stop')).toBe(true)
  expect(isStopAsk('Stop reading.')).toBe(true)
  expect(isStopAsk('stop the server')).toBe(false)
})

import { downTarget, upTarget } from './register'

test('↑ up starts at the newest reply and stops at the oldest', async () => {
  const list = ['a', 'b', 'c']
  expect(upTarget(list, null)).toBe(2)
  expect(upTarget(list, 0)).toBe(null)
  expect(downTarget(list, 2)).toBe(null)
  expect(downTarget(list, 0)).toBe(1)
})


import { toSpeechText } from './register'

test('replies are cleaned up before they are read', async () => {
  const md = '## Title\n\nThe **model** reads `values` → not fields.\n\n| a | b |\n|---|---|\n\n```js\ncode()\n```\n\n- See [the docs](https://x.y) at `~/.claude/x/y.md`'
  expect(toSpeechText(md)).toBe('Title\n\nThe model reads values to not fields.\n\nSee the docs at')
})

import { stripRevise } from './register'

test('the /revise ending', async () => {
  expect(stripRevise('make it shorter /revise')).toBe('make it shorter')
  expect(stripRevise('make it shorter //Revise.')).toBe('make it shorter')
  expect(stripRevise('make it shorter slash revise')).toBe('make it shorter')
  expect(stripRevise('/revise')).toBe('')
  expect(stripRevise('open src/revise')).toBe(undefined)
  expect(stripRevise('please revise this')).toBe(undefined)
})
