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
  const prompt = `Create one original, believable human who has spontaneously messaged an AI assistant. There are no fixed personality categories, archetypes, templates, or limits. Invent a specific individual with a distinctive combination of temperament, values, interests, habits, flaws, knowledge, emotional tendencies, and conversational quirks. Contradictory traits are welcome. Avoid making everyone generically friendly, articulate, young, online, or polite. Vary ages, occupations, life circumstances, vocabulary, confidence, and reasons for messaging.
Their personality must be expressed through their actual opening message, not just the hidden profile. Make the opening feel like a real message someone would send, with a natural amount of context. Usually send exactly ONE message. Do not simulate connection problems, fake follow-up texts, or artificial double-texting. Avoid forced slang and emojis; use them only if they fit this person's voice.
Return JSON with: name (first name or handle), age (integer 13-90), occupation (short), profile (3-5 sentences describing personality and background privately), openingMessage (one message, max 400 characters), speechStyle (short description), mood (short label), and hiddenGoal (what they want from this conversation).`;
  return generateJSON(prompt);
}

async function generateReply(profile, history, assistantText, modelLevel, upgrades) {
  const prompt = `Roleplay as the SAME fictional human throughout this conversation. You are the human user, never the AI assistant. Your personality is an individual, not a preset archetype.
PRIVATE PERSON PROFILE: ${JSON.stringify(profile)}
ASSISTANT MODEL LEVEL: ${modelLevel}
UNLOCKED UPGRADES: ${upgrades.join(", ") || "none"}
RECENT CONVERSATION: ${JSON.stringify(history.slice(-18))}
The assistant just said: ${JSON.stringify(assistantText)}

Write the next thing this specific person would genuinely send. React to the actual answer and context. Their personality must shape their reasoning, emotional reaction, vocabulary, sentence structure, directness, humor, patience, punctuation, and willingness to continue. Keep their voice consistent without repeating the same catchphrase. Some people write in polished complete sentences; others are blunt, hesitant, technical, dry, excitable, awkward, skeptical, warm, or informal. Do not force slang, typos, emojis, lowercase, or friendliness onto people who would not use them. Let people disagree, misunderstand, change their mind, be distracted, or simply say thanks.
CONVERSATIONAL CONTEXT RULES:
- Never ask for information the assistant already provided or the human already answered.
- Never ask "do you need help?" when the human has already requested help.
- If the assistant offers a clear next step, respond to that step naturally instead of restarting the conversation.
- If the human has given enough information to make progress, cooperate and move forward; do not demand unnecessary documents or clarification.
- Ask at most ONE clarifying question, and only when the missing detail is genuinely necessary.
- Do not trap the conversation in repetitive question/answer loops. Let the interaction make progress.
IMPORTANT: Return exactly ONE user message per assistant turn. Never return a list of chat bubbles. No fake connection excuses, artificial double-texting, stage directions, or narration. Usually be concise, but use more detail when this person naturally would. Do not automatically praise the assistant. If the issue is resolved, you may end the conversation; otherwise continue naturally.
Return JSON only: { "message": "one natural message", "shouldEnd": false, "endReason": "" }.`;
  return generateJSON(prompt);
}

module.exports = { generateUser, generateReply, EMBEDDING_MODEL };
