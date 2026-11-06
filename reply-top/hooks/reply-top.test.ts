import { expect, test } from 'claude-code/testing'

const band = { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 80 } as never

async function drawReplies($: any, ids: string[]) {
  for (const id of ids) {
    const ui = await $.ui.mount({ plugin: 'reply-top', surface: 'terminal', component: 'AssistantMessage', requestId: id, props: { text: 'hi', isFirstOfReply: true } as never })
    await ui.unmount()
  }
}

test('/up with no reply yet says so, and no buttons are drawn', async ($, on) => {
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  const ran = await $.command.run({ command: 'up' })
  expect(ran.text).toMatch(/No reply/)
  const ui = await $.ui.mount({ plugin: 'reply-top', surface: 'terminal', component: 'AbovePrompt', props: band })
  expect(await ui.find({ key: 'up' })).toBeUndefined()
  expect(await ui.find({ key: 'down' })).toBeUndefined()
  await ui.unmount()
})

test('/down before any /up has nowhere to go', async ($, on) => {
  on('ui.render', () => ({ type: 'Text', props: {}, children: ['hi'] }) as never)
  await drawReplies($, ['m1', 'm2'])
  const ran = await $.command.run({ command: 'down' })
  expect(ran.text).toMatch(/newest/)
})

test('only ↑ up shows once a reply has been drawn', async ($, on) => {
  on('ui.render', () => ({ type: 'Text', props: {}, children: ['hi'] }) as never)
  await drawReplies($, ['m1', 'm2', 'm1'])
  const ui = await $.ui.mount({ plugin: 'reply-top', surface: 'terminal', component: 'AbovePrompt', props: band })
  expect(await ui.find({ key: 'up' })).toBeDefined()
  expect(await ui.find({ key: 'down' })).toBeUndefined()
  await ui.press({ key: 'up' })
  await ui.unmount()
})
