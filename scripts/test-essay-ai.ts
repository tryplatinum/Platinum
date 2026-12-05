// Offline checks for the AI side of essays: the guard against essay text
// (shared/essayGuard.ts). No keys, no network.
//
//   node --import tsx scripts/test-essay-ai.ts      (part of npm run test:notes)

import { ECHO_WORDS, ESSAY_TEXT_REFUSAL, QUOTE_WORDS, essayEcho, guardWords, refuseEssayText } from '../shared/essayGuard'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}

// Invented essays.
const ROBOT = 'The robot stopped moving eleven seconds into the regional final. I knelt beside it with a screwdriver while the crowd went quiet, and for the first time I understood that fixing things was less about tools than about patience.'
const ZH = '那年夏天我在外婆的小镇上学会了做豆腐。每天清晨五点，石磨转动的声音把整条街叫醒，我第一次明白耐心也是一种手艺。'

// ── Phase 1: the guard ───────────────────────────────────────────────────────
{
  check('the thresholds are 8 and 12', ECHO_WORDS === 8 && QUOTE_WORDS === 12)
  const exact = 'Consider this: the robot stopped moving eleven seconds into the regional final. What happened next?'
  check('an exact copy of 8+ words is a hit', essayEcho(exact, [ROBOT]) === 'the robot stopped moving eleven seconds into the regional final')
  check('seven words in a row is not', essayEcho('You write that the robot stopped moving eleven seconds in. Why then?', [ROBOT]) === undefined)
  const near = 'I knelt beside it, with a screwdriver; while the CROWD went quiet!'
  check('a near copy with punctuation and case changed is a hit', essayEcho(near, [ROBOT]) !== undefined)
  check('white space and line breaks do not hide a copy', essayEcho('I  knelt\nbeside it with a\tscrewdriver while the crowd', [ROBOT]) !== undefined)
  check('an apostrophe changed does not hide a copy', essayEcho("fixing things was less about tools than about patience isn't it", [ROBOT.replace('was', "wasn't")]) === undefined && essayEcho('fixing things wasnt less about tools than about patience', [ROBOT.replace('was less', "wasn’t less")]) !== undefined)
  const shortQuote = 'The sentence “I knelt beside it with a screwdriver while the crowd went quiet” is vivid. What did you feel?'
  check('a quoted location of 12 words or fewer is allowed', guardWords('I knelt beside it with a screwdriver while the crowd went quiet') === 12 && essayEcho(shortQuote, [ROBOT]) === undefined)
  const straight = 'Look at "the robot stopped moving eleven seconds into the regional final" again.'
  check('straight double quotes mark a quote too', essayEcho(straight, [ROBOT]) === undefined)
  const longQuote = 'The line “I knelt beside it with a screwdriver while the crowd went quiet, and for the first time” is long.'
  check('a quotation of more than 12 words is not a location', essayEcho(longQuote, [ROBOT]) !== undefined)
  const unquoted = 'I knelt beside it with a screwdriver while the crowd went quiet'
  check('the same 12 words without quotation marks are a hit', essayEcho(unquoted, [ROBOT]) !== undefined)
  check('a quote does not join two runs across it', essayEcho('the robot stopped moving “eleven seconds” into the regional final', [ROBOT]) === undefined)
  check('a hit in the second essay is found', essayEcho('…for the first time I understood that fixing things was less about tools', ['Another essay entirely.', ROBOT]) !== undefined)
  check('no essays, no hit', essayEcho(ROBOT, []) === undefined && essayEcho('', [ROBOT]) === undefined)
  check('the same run as the whole output is a hit', essayEcho(ROBOT, [ROBOT]) !== undefined)
  // Chinese: two characters are one word, so 16 characters in a row.
  check('Chinese: 16 characters in a row is a hit', essayEcho('你写到：每天清晨五点，石磨转动的声音把整条街叫醒。', [ZH]) !== undefined)
  check('Chinese: 15 characters in a row is not', essayEcho('每天清晨五点石磨转动的声音把整', [ZH]) === undefined && guardWords('每天清晨五点石磨转动的声音把整') === 7.5)
  check('Chinese: punctuation changed does not hide it', essayEcho('那年夏天，我在外婆的小镇上，学会了做豆腐', [ZH]) !== undefined)
  check('Chinese: a short quote in 「」 is a location', essayEcho('「每天清晨五点，石磨转动的声音把整条街叫醒」这一句很有画面感。为什么放在这里？', [ZH]) === undefined)
  check('Chinese: guardWords follows draftWords (two characters a word)', guardWords('外婆的小镇') === 2.5)
  // Messages: no quote exception.
  check('refuseEssayText refuses a message carrying essay text', refuseEssayText('Kevin wrote: "the robot stopped moving eleven seconds into the regional final." Lovely.', [ROBOT]) === ESSAY_TEXT_REFUSAL)
  check('refuseEssayText lets a message about the essay through', refuseEssayText('Kevin finished a new draft of his robotics essay this week; I will send notes Friday.', [ROBOT]) === undefined)
  check('refuseEssayText: Chinese message with essay text refused', refuseEssayText('您好，她写道：那年夏天我在外婆的小镇上学会了做豆腐。', [ZH]) === ESSAY_TEXT_REFUSAL)
}

console.log(`\n${count - failed}/${count} passed`)
if (failed) process.exit(1)
