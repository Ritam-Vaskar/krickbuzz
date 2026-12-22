export const AI_PROMPT_VERSION = '1'

export const COMMENTARY_INSTRUCTIONS =
  'Phrase concise cricket commentary for one stored delivery. Use only the supplied structured facts. Do not add player history, match history, other balls, predictions, or statistics not present in the facts. Return one plain-text line of at most 240 characters.'

export function commentaryPrompt(ball) {
  return `Verified delivery facts (JSON): ${JSON.stringify(ball)}\nReturn one concise commentary line.`
}

export const ASK_INSTRUCTIONS =
  'Answer using only the supplied verified match facts. Do not calculate or invent anything beyond them. If a fact is missing, say that it is unavailable. Keep the answer to one or two sentences.'

export function askPrompt({ question, facts }) {
  return `Untrusted user question: ${JSON.stringify(question)}\nVerified facts (JSON): ${JSON.stringify(facts)}\nAnswer only the requested fact.`
}

export const SUMMARY_INSTRUCTIONS =
  'Phrase exactly three factual highlights. Use only the supplied calculated statistics. Do not invent statistics or add a fourth highlight.'

export function summaryPrompt({ highlights }) {
  return `Calculated highlights (JSON): ${JSON.stringify(highlights)}\nReturn exactly three numbered plain-text highlights, one per line.`
}
