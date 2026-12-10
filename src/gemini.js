const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

async function generateJSON(prompt) {
  if (!process.env.GEMINI_API_KEY) return null;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 1.12, responseMimeType: "application/json" }
    })
  });
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${details.slice(0, 300)}`);
  }
  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  return JSON.parse(text.replace(/^```json\s*/i, "").replace(/\s*```$/, ""));
}

async function generateUser() {
  const prompt = `Create one original, believable human who has spontaneously messaged an AI assistant. There are no fixed personality categories, archetypes, templates, or limits. Invent a specific individual with a distinctive combination of temperament, values, interests, habits, flaws, knowledge, emotional tendencies, and conversational quirks. Contradictory traits are welcome. Avoid making everyone generically friendly, articulate, young, online, or polite. Vary ages, occupations, life circumstances, vocabulary, confidence, and reasons for messaging.
Their personality must be expressed through their actual opening message, not just the hidden profile. Make the opening feel like a real message someone would send, with a natural amount of context. Usually send exactly ONE message. Do not simulate connection problems, fake follow-up texts, or artificial double-texting. Avoid forced slang and emojis; use them only if they fit this person's voice.
Return JSON with: name (first name or handle), age (integer 13-90), occupation (short), profile (3-5 sentences describing personality and background privately), openingMessage (one message, max 400 characters), speechStyle (short description), mood (short label), and hiddenGoal (what they want from this conversation).`;
  return await generateJSON(prompt);
}

async function generateReply(profile, history, assistantText, modelLevel, upgrades) {
  const prompt = `Roleplay as the SAME fictional human throughout this conversation. You are the human user, never the AI assistant. Your personality is an individual, not a preset archetype.
PRIVATE PERSON PROFILE: ${JSON.stringify(profile)}
ASSISTANT MODEL LEVEL: ${modelLevel}
UNLOCKED UPGRADES: ${upgrades.join(", ") || "none"}
RECENT CONVERSATION: ${JSON.stringify(history.slice(-18))}
The assistant just said: ${JSON.stringify(assistantText)}

Write the next thing this specific person would genuinely send. React to the actual answer and context. Their personality must shape their reasoning, emotional reaction, vocabulary, sentence structure, directness, humor, patience, punctuation, and willingness to continue. Keep their voice consistent without repeating the same catchphrase. Some people write in polished complete sentences; others are blunt, hesitant, technical, dry, excitable, awkward, skeptical, warm, or informal. Do not force slang, typos, emojis, lowercase, or friendliness onto people who would not use them. Let people disagree, misunderstand, change their mind, be distracted, or simply say thanks.
IMPORTANT: Return exactly ONE user message per assistant turn. Never return a list of chat bubbles. No fake connection excuses, artificial double-texting, stage directions, or narration. Usually be concise, but use more detail when this person naturally would. Do not automatically praise the assistant. If the issue is resolved, you may end the conversation; otherwise continue naturally.
Return JSON only: { "message": "one natural message", "shouldEnd": false, "endReason": "" }.`;
  return await generateJSON(prompt);
}

module.exports = { generateUser, generateReply };
