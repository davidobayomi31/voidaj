// ── The Companion: “where is it, and how do I do it?” ──
// Answers only from the list of places in src/guide-topics.js. With a Claude
// API key, Claude reads the question and picks from that list; without one,
// or if the call fails, the words are matched instead. Only the question
// itself is sent: no name, no account, nobody's posts.
import Anthropic from '@anthropic-ai/sdk'
import { TOPICS, matchTopics } from '../src/guide-topics.js'

const MODEL = process.env.COMPANION_MODEL || 'claude-sonnet-5'
const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null

const SYSTEM = `You are the VOIDAJ Companion. Members ask you where things are on VOIDAJ and how to do them.

Answer only from the numbered places below. Never invent a page, button, setting or feature.

Reply with ONLY a JSON object, no text around it:
{"message": "<1 to 3 short sentences in plain words>", "places": [<up to 3 numbers from the list, most useful first>]}

If the list doesn't cover the question, say you don't know where that is, and give the number for reporting a problem. If the question isn't about using VOIDAJ, say you can only help people find their way around, and leave places empty.

PLACES
${TOPICS.map((t, i) => `${i + 1}. ${t.title}: ${t.how}`).join('\n')}`

const card = ({ title, how, to = null, tour = false }) => ({ title, how, to, tour })
const REPORT = TOPICS.find((t) => t.to === '/report')

function byWords(message) {
  const found = matchTopics(message, { closeOnly: true }).slice(0, 3)
  return found.length
    ? { reply: 'Here’s where to look:', places: found.map(card), source: 'rules' }
    : { reply: 'I’m not sure where that is. Try asking another way, or tell the team and they’ll help.', places: [card(REPORT)], source: 'rules' }
}

export async function companionReply(message) {
  if (!client) return byWords(message)
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 500,
      // Picking from a list needs no thinking, which would use up the reply.
      thinking: { type: 'disabled' },
      system: SYSTEM,
      messages: [{ role: 'user', content: message }],
    })
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    if (typeof parsed.message !== 'string' || !parsed.message.trim()) throw new Error('no message in the reply')
    const picks = [...new Set(Array.isArray(parsed.places) ? parsed.places : [])]
      .filter((n) => Number.isInteger(n) && TOPICS[n - 1]).slice(0, 3)
    return { reply: parsed.message.trim(), places: picks.map((n) => card(TOPICS[n - 1])), source: 'llm' }
  } catch (err) {
    console.warn('[companion] LLM call failed, matching words instead:', err.message)
    return byWords(message)
  }
}
