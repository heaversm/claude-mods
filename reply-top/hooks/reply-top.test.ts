import { expect, test } from 'claude-code/testing'

test('/top with no reply yet says so', async $ => {
  const ran = await $.command.run({ command: 'top' })
  expect(ran.text).toMatch(/No reply/)
})

test('/top goes for the newest reply once one has been drawn', async ($, on) => {
  on('ui.render', () => ({ type: 'Text', props: {}, children: ['hi'] }) as never)
  for (const id of ['m1', 'm2', 'm1']) {
    const ui = await $.ui.mount({ plugin: 'reply-top', surface: 'terminal', component: 'AssistantMessage', requestId: id, props: { text: 'hi', isFirstOfReply: true } as never })
    await ui.unmount()
  }
  // The test kit can't scroll a real transcript; the mod still has to try, and answer.
  const ran = await $.command.run({ command: 'top' })
  expect(ran.text ?? '').not.toMatch(/No reply/)
})

test('the ↑ top button is drawn above the prompt', async ($, on) => {
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  const ui = await $.ui.mount({ plugin: 'reply-top', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 80 } as never })
  expect(await ui.find({ key: 'top' })).toBeDefined()
  await ui.press({ key: 'top' })
  await ui.unmount()
})
