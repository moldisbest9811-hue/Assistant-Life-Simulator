require("dotenv").config();
const express = require("express");
const path = require("node:path");
const { state, addMessage, getConversation, createConversation, closeConversation, buyUpgrade, db } = require("./src/engine");
const { generateUser, generateReply } = require("./src/gemini");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/state", (_req, res) => res.json(state()));

app.get("/api/conversations", (_req, res) => {
  const rows = db.prepare("SELECT id, user_name, status, updated_at FROM conversations ORDER BY updated_at DESC LIMIT 50").all();
  res.json(rows);
});

app.get("/api/conversations/:id", (req, res) => {
  const item = getConversation(req.params.id);
  if (!item) return res.status(404).json({ error: "Conversation not found." });
  res.json(item);
});

app.post("/api/users/new", async (_req, res) => {
  try {
    let profile = await generateUser();
    if (!profile) {
      const names = ["Tyler", "Camila", "Derek", "Jayden", "Morgan", "Alex", "Riley", "Sam", "Jordan", "Casey"];
      const name = names[Math.floor(Math.random() * names.length)];
      const openers = ["yo can you help me with something", "wait i have a question 😭", "this might be a stupid question but", "okay so i messed something up", "hey are you actually good at coding", "bro what does this even mean"];
      profile = { name, age: 18 + Math.floor(Math.random() * 35), occupation: "Everyday user", profile: "A fictional user with an improvised personality. Their personality and needs should emerge through conversation.", openingMessage: openers[Math.floor(Math.random() * openers.length)], speechStyle: "Casual texting", mood: "curious", hiddenGoal: "Get help with an unspecified everyday problem." };
    }
    if (!profile.name || !profile.openingMessage) throw new Error("The user generator returned an incomplete profile.");
    res.json(createConversation(profile));
  } catch (error) {
    console.error(error);
    res.status(502).json({ error: "Couldn't generate a new user. Check your Gemini configuration and try again." });
  }
});

app.post("/api/conversations/:id/messages", async (req, res) => {
  const conversation = getConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  if (conversation.status !== "open") return res.status(409).json({ error: "This conversation is closed." });
  const content = String(req.body.content || "").trim().slice(0, 6000);
  if (!content) return res.status(400).json({ error: "Message cannot be empty." });

  addMessage(conversation.id, "assistant", content);
  const currentState = state();
  try {
    let generated = await generateReply(conversation.profile, getConversation(conversation.id).messages, content, currentState.model_level, currentState.upgrades);
    if (!generated) generated = { messages: ["okay wait that actually makes sense"], shouldEnd: false, endReason: "" };
    const messages = (generated.messages || []).filter(Boolean).slice(0, 3);
    for (const message of messages) addMessage(conversation.id, "user", String(message).slice(0, 1200));
    res.json({ conversation: getConversation(conversation.id), shouldEnd: Boolean(generated.shouldEnd), endReason: generated.endReason || "" });
  } catch (error) {
    console.error(error);
    res.status(502).json({ error: "Gemini couldn't generate the user's reply. Your message was saved; try sending another message." });
  }
});

app.post("/api/conversations/:id/close", (req, res) => {
  const result = closeConversation(req.params.id, req.body.rating, req.body.review);
  if (!result) return res.status(400).json({ error: "Conversation is already closed or doesn't exist." });
  res.json({ ...result, state: state() });
});

app.post("/api/upgrades/:id/buy", (req, res) => {
  const result = buyUpgrade(req.params.id);
  if (result.error) return res.status(400).json(result);
  res.json({ state: state() });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Assistant Life Simulator running at http://localhost:${port}`));
