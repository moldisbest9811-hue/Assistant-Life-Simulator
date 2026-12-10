require("dotenv").config();
const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { state, addMessage, getConversation, createConversation, closeConversation, buyUpgrade, db, startShift, endShift, managementInbox, markManagementRead, fireManagementEvent } = require("./src/engine");
const { generateUser, generateReply } = require("./src/gemini");
const company = require("./src/company");
const world = require("./src/world");

const app = express();
app.use(express.json({ limit: "12mb" }));
app.use(express.static(path.join(__dirname, "public")));

const uploadDir = path.join(__dirname, "data", "uploads");
fs.mkdirSync(uploadDir, { recursive: true });
const allowedExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".txt", ".md", ".csv", ".json", ".js", ".ts", ".py", ".cpp", ".h", ".html", ".css", ".zip"]);
const maxUploadBytes = 8 * 1024 * 1024;

app.post("/api/conversations/:id/attachments", (req, res) => {
  const conversation = getConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  if (conversation.status !== "open") return res.status(409).json({ error: "This conversation is closed." });
  const originalName = path.basename(String(req.body.name || "attachment").replaceAll("/", "_").replaceAll("\\\\", "_")).slice(0, 180);
  const extension = path.extname(originalName).toLowerCase();
  const mimeType = String(req.body.mimeType || "application/octet-stream").slice(0, 120);
  const encoded = String(req.body.data || "");
  const match = encoded.match(/^data:[^;,]+;base64,([A-Za-z0-9+/=]+)$/);
  if (!allowedExtensions.has(extension)) return res.status(415).json({ error: "That file type isn't supported." });
  if (!match) return res.status(400).json({ error: "The uploaded file data is invalid." });
  const buffer = Buffer.from(match[1], "base64");
  if (!buffer.length || buffer.length > maxUploadBytes) return res.status(413).json({ error: "Files must be smaller than 8 MB." });
  const id = crypto.randomUUID();
  const storedName = id + extension;
  fs.writeFileSync(path.join(uploadDir, storedName), buffer, { flag: "wx" });
  db.prepare("INSERT INTO attachments (id, conversation_id, original_name, stored_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, conversation.id, originalName, storedName, mimeType, buffer.length);
  res.status(201).json({ attachment: { id, original_name: originalName, mime_type: mimeType, size_bytes: buffer.length } });
});

app.get("/api/attachments/:id/download", (req, res) => {
  const item = db.prepare("SELECT * FROM attachments WHERE id = ?").get(req.params.id);
  if (!item) return res.status(404).json({ error: "Attachment not found." });
  const filePath = path.join(uploadDir, item.stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: "The stored file is missing." });
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(item.original_name));
  res.sendFile(filePath);
});

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "Assistant Life Simulator" }));
app.get("/api/state", (_req, res) => { world.tick(); res.json(state()); });

app.get("/api/conversations", (_req, res) => {
  const rows = db.prepare("SELECT id, user_name, status, updated_at FROM conversations ORDER BY updated_at DESC LIMIT 50").all();
  res.json(rows);
});

app.get("/api/conversations/:id", (req, res) => {
  const item = getConversation(req.params.id);
  if (!item) return res.status(404).json({ error: "Conversation not found." });
  res.json(item);
});

function createFallbackProfile() {
  const people = [
    { name: "Camila", age: 19, occupation: "College student", profile: "Friendly but easily embarrassed. Overthinks simple things and uses humor when nervous. She is expressive but not relentlessly bubbly.", openingMessage: "wait can i ask you something kinda embarrassing 😭", speechStyle: "Casual, expressive texting", mood: "nervous", hiddenGoal: "Get reassurance about an awkward social situation." },
    { name: "Derek", age: 27, occupation: "IT support technician", profile: "Direct, impatient with vague answers, but genuinely curious and appreciates practical help. He writes short, plain messages.", openingMessage: "My PC keeps restarting. Any idea where I should start?", speechStyle: "Blunt, practical, informal", mood: "frustrated", hiddenGoal: "Troubleshoot a computer problem." },
    { name: "Morgan", age: 34, occupation: "Restaurant manager", profile: "Busy, practical, dry sense of humor. Wants useful answers without unnecessary explanation. Uses complete sentences.", openingMessage: "I need help writing a message to an employee. It's a bit awkward.", speechStyle: "Concise, composed, dry", mood: "focused", hiddenGoal: "Handle a difficult workplace conversation." },
    { name: "Jayden", age: 18, occupation: "Student", profile: "Energetic, distractible, jokes around, and sometimes changes subjects. Uses casual internet language but not in every sentence.", openingMessage: "how do people actually study for exams without going insane", speechStyle: "Relaxed, energetic, casual", mood: "overwhelmed", hiddenGoal: "Find a realistic study strategy." },
    { name: "Riley", age: 23, occupation: "Freelance designer", profile: "Creative and opinionated. Dislikes generic advice and will push back when suggestions feel impersonal. Writes thoughtfully.", openingMessage: "Could you give me honest feedback on an idea? I'd rather hear what's wrong with it than get empty praise.", speechStyle: "Thoughtful, candid, relaxed", mood: "curious", hiddenGoal: "Get candid feedback on a creative idea." }
  ];
  const base = people[Math.floor(Math.random() * people.length)];
  const variations = [
    "They are having a surprisingly good day and are more patient than usual.",
    "They are short on time and prefer a direct answer.",
    "They are skeptical because previous advice has not helped.",
    "They are embarrassed to ask and try to hide it with humor.",
    "They are curious and enjoy understanding why something works.",
    "They are stressed, but still trying to be considerate."
  ];
  const moods = ["curious", "stressed", "hopeful", "frustrated", "embarrassed", "focused"];
  return {
    ...base,
    profile: base.profile + " " + variations[Math.floor(Math.random() * variations.length)],
    mood: moods[Math.floor(Math.random() * moods.length)]
  };
}

app.post("/api/users/new", async (_req, res) => {
  try {
    let profile = world.returningCustomer();
    try {
      if (!profile) profile = await generateUser();
    } catch (error) {
      console.warn("Gemini user generation unavailable; using local fallback:", error.message);
    }
    if (!profile) profile = createFallbackProfile();
    if (!profile.name || !profile.openingMessage) throw new Error("The user generator returned an incomplete profile.");
    const conversation = createConversation(profile);
    world.recordCustomer(profile);
    res.json(conversation);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Couldn't create a conversation. Check the server terminal for details." });
  }
});

const conversationsGenerating = new Set();

app.post("/api/conversations/:id/messages", async (req, res) => {
  const conversation = getConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  if (conversation.status !== "open") return res.status(409).json({ error: "This conversation is closed." });
  if (conversationsGenerating.has(conversation.id)) {
    return res.status(409).json({ error: "This user is already replying. Please wait a moment." });
  }

  const content = String(req.body.content || "").trim().slice(0, 6000);
  if (!content) return res.status(400).json({ error: "Message cannot be empty." });

  conversationsGenerating.add(conversation.id);
  try {
    const currentState = state();
    const history = [...conversation.messages, { role: "assistant", content }];
    let generated;
    try {
      generated = await generateReply(conversation.profile, history, content, currentState.model_level, currentState.upgrades);
    } catch (error) {
      console.warn("NPC reply generation failed:", error.message);
      if (error.quotaExhausted) {
        return res.status(429).json({
          error: "Gemini's daily free-tier quota is exhausted. Your message was not sent or saved. Check your Google AI Studio quota or wait for the daily reset.",
          quotaExhausted: true,
          retryable: false
        });
      }
      return res.status(503).json({
        error: "Gemini is temporarily unavailable. Your message wasn't sent—please try again in a moment.",
        retryable: true
      });
    }

    const reply = String(generated?.message || "").trim().slice(0, 2000);
    if (!reply) {
      return res.status(502).json({ error: "The user didn't generate a reply. Your message wasn't sent; please try again.", retryable: true });
    }

    // Save both messages only after generation succeeds. Failed API calls never become fake NPC dialogue.
    addMessage(conversation.id, "assistant", content);
    addMessage(conversation.id, "user", reply);
    world.action("message");
    const updated = getConversation(conversation.id);
    res.json({ conversation: updated, shouldEnd: Boolean(generated?.shouldEnd), endReason: generated?.endReason || "" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "The message could not be saved. Please try again." });
  } finally {
    conversationsGenerating.delete(conversation.id);
  }
});

app.post("/api/conversations/:id/close", (req, res) => {
  if (conversationsGenerating.has(req.params.id)) {
    return res.status(409).json({ error: "This user is still replying. Wait for the response before closing the conversation." });
  }
  const result = closeConversation(req.params.id, req.body.rating, req.body.review);
  if (!result) return res.status(400).json({ error: "Conversation is already closed or doesn't exist." });
  const conversation = getConversation(req.params.id);
  if (conversation) world.recordClose(conversation.profile, Number(req.body.rating));
  res.json({ ...result, state: state() });
});

app.get("/api/world", (_req,res)=>{ world.tick(); res.json(world.dashboard()); });
app.post("/api/world/events", (_req,res)=>{ world.tick(true); res.json(world.dashboard()); });
app.post("/api/world/chat", (_req,res)=>{ world.teamMessage(); res.json(world.dashboard()); });
app.post("/api/world/minigames/:game/start", (req,res)=>{ const r=world.startGame(req.params.game); if(r.error)return res.status(400).json(r); res.json(r); });
app.post("/api/world/minigames/:id/answer", (req,res)=>{ const r=world.answerGame(req.params.id,req.body.choice); if(r.error)return res.status(400).json(r); res.json(r); });
app.post("/api/world/office/:id/buy", (req,res)=>{ const r=world.purchaseOffice(req.params.id); if(r.error)return res.status(400).json(r); res.json({...r,world:world.dashboard(),state:state()}); });

app.get("/api/company", (_req,res)=>res.json(company.dashboard()));
app.post("/api/company/projects/:id/start", (req,res)=>{const r=company.startProject(req.params.id);if(r.error)return res.status(400).json(r);res.json({...r,company:company.dashboard()});});
app.post("/api/company/projects/:id/complete", (req,res)=>{const r=company.completeProject(req.params.id);if(r.error)return res.status(400).json(r);res.json({...r,company:company.dashboard()});});
app.post("/api/company/contracts/:id/accept", (req,res)=>{const r=company.acceptContract(req.params.id);if(r.error)return res.status(400).json(r);res.json({...r,company:company.dashboard()});});
app.post("/api/company/contracts/:id/deliver", (req,res)=>{const r=company.deliverContract(req.params.id);if(r.error)return res.status(400).json(r);res.json({...r,company:company.dashboard()});});
app.post("/api/company/staff/:id/hire", (req,res)=>{const r=company.hireStaff(req.params.id);if(r.error)return res.status(400).json(r);world.action("hire");res.json({...r,company:company.dashboard()});});
app.post("/api/company/team-checkin", (_req,res)=>{const r=company.moraleEvent();if(r.error)return res.status(400).json(r);world.action("checkin");res.json({...r,company:company.dashboard()});});
app.post("/api/company/incidents/random", (_req,res)=>{const r=company.createIncident();world.action("incident");res.json({...r,company:company.dashboard()});});
app.post("/api/company/incidents/:id/resolve", (req,res)=>{const r=company.resolveIncident(Number(req.params.id));if(r.error)return res.status(400).json(r);res.json({...r,company:company.dashboard()});});
app.post("/api/company/market/update", (_req,res)=>res.json({...company.marketUpdate(),company:company.dashboard()}));

app.get("/api/management", (_req, res) => res.json(managementInbox()));
app.post("/api/management/:id/read", (req, res) => { markManagementRead(Number(req.params.id)); res.json({ success: true }); });
app.post("/api/shifts/start", (req, res) => {
  const type = String(req.body.type || "");
  const result = startShift(type);
  if (result.error) return res.status(400).json(result);
  if (type === "night") world.action("night");
  res.json(result);
});
app.post("/api/shifts/end", (_req, res) => {
  const result = endShift();
  if (result.error) return res.status(400).json(result);
  res.json(result);
});
app.post("/api/management/simulate-event", (_req, res) => {
  fireManagementEvent();
  res.json({ messages: managementInbox(), state: state() });
});

app.post("/api/upgrades/:id/buy", (req, res) => {
  const result = buyUpgrade(req.params.id);
  if (result.error) return res.status(400).json(result);
  res.json({ state: state() });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Assistant Life Simulator running at http://localhost:${port}`));
