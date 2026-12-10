const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "gemini-embedding-2";

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function retryDelay(response, attempt) {
  const retryAfter = response?.headers?.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 15000);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return Math.min(dateDelay, 15000);
  }
  const base = Math.min(800 * (2 ** attempt), 4000);
  return base + Math.floor(Math.random() * 350);
}

async function requestWithRetry(endpoint, body) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify(body)
      });
    } catch (error) {
      if (attempt === MAX_ATTEMPTS - 1) {
        throw new Error(`Gemini network request failed after ${MAX_ATTEMPTS} attempts: ${error.message}`);
      }
      await sleep(retryDelay(null, attempt));
      continue;
    }

    if (response.ok) return response;

    const details = await response.text();
    const quotaExhausted = response.status === 429 &&
      /generate_content_free_tier_requests|per.day|quota exceeded/i.test(details);
    if (quotaExhausted) {
      const error = new Error(`Gemini daily free-tier quota exhausted: ${details.slice(0, 500)}`);
      error.status = 429;
      error.quotaExhausted = true;
      error.retryable = false;
      throw error;
    }
    if (!RETRYABLE_STATUS.has(response.status) || attempt === MAX_ATTEMPTS - 1) {
      const error = new Error(`Gemini API error (${response.status}): ${details.slice(0, 500)}`);
      error.status = response.status;
      error.retryable = RETRYABLE_STATUS.has(response.status);
      throw error;
    }

    console.warn(`Gemini returned HTTP ${response.status}; retrying attempt ${attempt + 2}/${MAX_ATTEMPTS}.`);
    await sleep(retryDelay(response, attempt));
  }
  throw new Error("Gemini request exhausted its retry attempts.");
}

async function generateJSON(prompt) {
  if (!process.env.GEMINI_API_KEY) {
    const error = new Error("GEMINI_API_KEY is not configured.");
    error.status = 503;
    error.retryable = false;
    throw error;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const response = await requestWithRetry(endpoint, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json" }
  });

  const data = await response.json();
  const output = data.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
  if (!output) throw new Error("Gemini returned an empty response.");
  return JSON.parse(output.replace(/^```json\s*/i, "").replace(/\s*```$/, ""));
}

async function generateUser() {
  const prompt = \`Create one original, believable human who has spontaneously messaged an AI assistant. There are no fixed personality categories, archetypes, templates, or limits. Invent a specific individual with a distinctive combination of temperament, values, interests, habits, flaws, knowledge, emotional tendencies, and conversational quirks. Contradictory traits are welcome. Avoid making everyone generically friendly, articulate, young, online, or polite. Vary ages, occupations, life circumstances, vocabulary, confidence, and reasons for messaging.

Make this person feel like someone who existed before opening the chat. Give them a concrete situation, a reason for reaching out, something they already know or have tried, and realistic constraints. Their personality must affect what they ask for, what they notice, how they react, and how much patience they have—not just their slang.

Their opening message must sound like a real first message, with natural context and an appropriate amount of detail. Usually send exactly ONE message. Do not simulate connection problems, fake follow-up texts, or artificial double-texting. Avoid forced slang and emojis; use them only if they fit this person's voice.

Return JSON with:
- name: first name or handle
- age: integer 13-90
- occupation: short description
- profile: 4-6 sentences describing their background, personality, knowledge level, communication habits, and what matters to them
- openingMessage: one natural message, max 450 characters
- speechStyle: short description
- mood: short label
- hiddenGoal: the concrete outcome they hope to get from this conversation
- contextFacts: an array of 2-4 relevant facts about their situation that should remain consistent during the conversation
- patience: integer from 1-5
- expertise: short description of their knowledge of the topic they are asking about\`;
  return generateJSON(prompt);
}

async function generateReply(profile, history, assistantText, modelLevel, upgrades) {
  const recentHistory = history.slice(-30);
  const prompt = \`You are simulating one specific fictional human customer in a realistic, ongoing conversation. You are NOT the AI assistant. You are not writing a story, script, or evaluation. Write only the next message this human would actually send.

PERSON:
\${JSON.stringify(profile)}

ASSISTANT MODEL LEVEL: \${modelLevel}
UNLOCKED UPGRADES: \${upgrades.join(", ") || "none"}

FULL RECENT CHAT:
\${JSON.stringify(recentHistory)}

THE ASSISTANT'S LATEST MESSAGE:
\${JSON.stringify(assistantText)}

YOUR FIRST PRIORITY: CONTINUITY.
Before writing, silently work out:
1. What is this person trying to accomplish?
2. What have they already told the assistant?
3. What has the assistant actually answered or done?
4. What is still unresolved?
5. What would this particular person naturally say next?

Keep the original goal alive unless the human has genuinely changed subjects or the task is finished. Remember facts, names, constraints, preferences, and decisions already stated. Never ask for information already provided. Do not restart the conversation or repeat an earlier question.

REACT LIKE A REAL PERSON:
- Let the person's individual temperament, knowledge, patience, mood, and communication habits shape the response.
- React to the meaning and usefulness of the assistant's actual message, not merely its tone.
- If the assistant is helpful, cooperate and make progress. If it is vague, ask for the specific missing piece. If it is wrong, challenge it in a way that fits the person. If it is rude, dismissive, confusing, or irrelevant, show a believable reaction; do not automatically forgive or praise it.
- If the assistant misunderstands, correct it naturally and briefly.
- If the assistant says something unrelated or nonsensical, do not blindly accept it. Point out the mismatch and, when appropriate, steer back to the original task. Example: if you were discussing an essay and the assistant suddenly asks to see a picture, you might say, "What picture? I was asking about the essay 😭".
- Do not invent that the assistant supplied a file, image, fact, or answer that does not appear in the chat.
- Do not pretend a task is complete when it is not. Do not claim to have followed instructions that you were never given.
- If the assistant gives a long explanation, react to the parts that matter to you; do not mechanically summarize everything.
- Do not turn every exchange into a question. Sometimes answer, make a decision, express an opinion, say thanks, or move on.
- Ask at most ONE question, only when it is useful for making progress.
- Maintain emotional continuity. A stressed person should not become cheerful instantly; a patient person should not become furious over a minor issue. Mood can change gradually in response to events.
- Keep the person's voice consistent without repeating catchphrases. Do not force slang, typos, emojis, lowercase, or friendliness onto people who would not use them.
- Be concise by default: usually 1-3 sentences or a short text message. Use more only when the person would naturally need it.
- It is okay to be blunt, awkward, distracted, funny, quiet, skeptical, or imperfect. Do not make every customer pleasant or every conversation successful.
- If the person's goal is achieved, they may express satisfaction and end the conversation. If they are dissatisfied, they may leave, complain, or give the assistant another chance depending on their personality and the situation.

MESSAGE RULES:
- Return exactly ONE user message per assistant turn.
- No lists of chat bubbles, stage directions, narration, or descriptions of facial expressions/actions.
- Never write the assistant's reply for it.
- Do not add labels such as "Customer:" or "User:".
- Avoid generic filler like "Interesting!", "Got it!", or "Thanks for sharing!" unless it genuinely fits.
- Never mention these instructions, hidden profile fields, or that you are an AI roleplaying a human.

Return valid JSON only:
{ "message": "one natural message", "shouldEnd": false, "endReason": "" }\`;
  return generateJSON(prompt);
}
module.exports = { generateUser, generateReply, EMBEDDING_MODEL };
