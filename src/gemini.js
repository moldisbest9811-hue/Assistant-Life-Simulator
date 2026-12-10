const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

async function generateJSON(prompt) {
  if (!process.env.GEMINI_API_KEY) return null;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 1.05, responseMimeType: "application/json" }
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
  const prompt = `Invent one completely original fictional human who has decided to message an AI assistant. There are NO predefined personality categories, templates, archetypes, or limits. Invent any believable personality and any combination of traits, including contradictions, unusual habits, niche interests, awkwardness, rudeness, warmth, confusion, expertise, immaturity, or unusual communication patterns. Do not make everyone polite, articulate, reasonable, or likable. Make this person feel like an individual, not a character bio. Their first message must sound like an actual casual text message, not a formal prompt or an introduction. Usually keep it short and natural; they may use typos, slang, abbreviations, punctuation, emojis, or multiple thoughts. Avoid theatrical exposition and long paragraphs.
Return JSON with: name (first name or handle), age (integer 13-90), occupation (short), profile (2-4 sentences describing private personality/background for simulation, not shown to player), openingMessage (their actual first message, max 240 characters), speechStyle (short description), mood (short label), and hiddenGoal (what they want from this conversation).`;
  return await generateJSON(prompt);
}

async function generateReply(profile, history, assistantText, modelLevel, upgrades) {
  const prompt = `You are roleplaying one fictional human user in a realistic messaging conversation with an AI assistant. Stay in character. You are NOT the assistant. Never describe your personality or explain that you are roleplaying.
PERSON: ${JSON.stringify(profile)}
ASSISTANT MODEL LEVEL: ${modelLevel}
UNLOCKED UPGRADES: ${upgrades.join(", ") || "none"}
CONVERSATION SO FAR: ${JSON.stringify(history.slice(-14))}
The assistant just replied: ${JSON.stringify(assistantText)}
Respond as this person would genuinely respond. React to what was actually said. You may be pleased, confused, annoyed, amused, skeptical, grateful, bored, or done. Do not automatically praise the assistant. Keep messages conversational and usually brief. You can send 1-3 short chat bubbles, change topic naturally, make typos, use slang, or ask a follow-up. Do not force a productive conversation. Do not write stage directions or narration. If the assistant's answer is confusing, say so naturally. If the user has achieved what they wanted, you may end the conversation.
Return JSON only: { "messages": ["first short bubble", "optional second bubble"], "shouldEnd": false, "endReason": "" }.`;
  return await generateJSON(prompt);
}

module.exports = { generateUser, generateReply };
