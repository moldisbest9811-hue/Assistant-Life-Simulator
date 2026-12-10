require("dotenv").config();
const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { state, addMessage, getConversation, createConversation, closeConversation, buyUpgrade, db, startShift, endShift, managementInbox, markManagementRead, fireManagementEvent } = require("./src/engine");
const { generateUser, generateReply } = require("./src/gemini");
const company = require("./src/company");
const world = require("./src/world");
const comms = require("./src/comms");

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

app.post("/api/reset", (req, res) => {
  if (String(req.body.confirmation || "") !== "RESET") {
    return res.status(400).json({ error: 'Type RESET to confirm.' });
  }
  if (conversationsGenerating.size > 0) {
    return res.status(409).json({ error: "Wait for active customer replies to finish before resetting." });
  }
  try {
    const resetProgress = db.transaction(() => {
      db.exec(`
        DELETE FROM messages;
        DELETE FROM attachments;
        DELETE FROM conversations;
        DELETE FROM upgrades;
        DELETE FROM management_messages;
        DELETE FROM internal_chat_messages;
        DELETE FROM shifts;
        DELETE FROM world_events;
        DELETE FROM employee_chat;
        DELETE FROM npc_relationships;
        DELETE FROM customer_inbox;
        DELETE FROM daily_challenges;
        DELETE FROM minigame_sessions;
        DELETE FROM company_incidents;
        DELETE FROM company_events;
        UPDATE achievements SET unlocked_at = NULL;
        UPDATE office_items SET owned = 0;
        UPDATE company_projects SET status = 'available', started_at = NULL, completed_at = NULL;
        UPDATE company_contracts SET status = 'available';
        UPDATE company_staff SET hired = 0, morale = 75, hired_at = CURRENT_TIMESTAMP;
        UPDATE company_market SET last_move = CASE id
          WHEN 'cinder' THEN 'Launched a low-cost model tier'
          WHEN 'vertex' THEN 'Won a regional enterprise pilot'
          WHEN 'lumen' THEN 'Announced a research partnership'
          ELSE last_move END;
        UPDATE game_state SET balance = 0, reputation = 50, trust = 50,
          total_conversations = 0, total_messages = 0, model_level = 1,
          model_name = 'Basic Assistant', operating_costs = 0, company_reputation = 50
          WHERE id = 1;
        UPDATE career_state SET rank = 'Probationary Assistant', level = 1,
          warnings = 0, quality_score = 50, total_shifts = 0,
          total_earnings = 0, active_shift_id = NULL, research_points = 0
          WHERE id = 1;
      `);
    });
    resetProgress();
    for (const file of fs.readdirSync(uploadDir)) {
      const filePath = path.join(uploadDir, file);
      if (fs.statSync(filePath).isFile()) fs.unlinkSync(filePath);
    }
    res.json({ success: true, state: state(), world: world.dashboard(), company: company.dashboard() });
  } catch (error) {
    console.error("Game reset failed:", error);
    res.status(500).json({ error: "The game could not be reset. Check the server terminal." });
  }
});

app.get("/api/comms/:channel", (req,res) => {
  if (!["ai_group","openai_hq"].includes(req.params.channel)) return res.status(404).json({error:"Channel not found."});
  res.json({messages:comms.getMessages(req.params.channel)});
});
app.post("/api/comms/:channel", (req,res) => {
  const result=comms.post(req.params.channel,req.body.content);
  if(result.error)return res.status(400).json(result);
  res.json(result);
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
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const names = ["Alex","Sam","Jordan","Taylor","Casey","Morgan","Jamie","Riley","Cameron","Avery","Drew","Quinn","Robin","Jules","Micah","Sasha","Devin","Rowan","Elliot","Reese"];
  const surnames = ["Bennett","Cole","Hayes","Morgan","Reed","Brooks","Parker","Diaz","Foster","Kim","Patel","Wright","Chen","Price","Turner"];
  const occupations = ["student","retired mechanic","night-shift nurse","freelance illustrator","warehouse supervisor","graduate researcher","small business owner","barista","software tester","parent working from home","electrician","museum assistant","accountant","delivery driver","music teacher"];
  const traits = [
    "quietly competitive","warm but guarded","blunt and impatient with waffle","curious and easily sidetracked",
    "meticulous and skeptical","optimistic but disorganized","dryly funny and observant","confident but surprisingly sensitive",
    "shy with strangers and outspoken about favorite subjects","generous but stubborn","highly analytical and socially awkward",
    "dramatic about minor inconveniences","calm under pressure but terrible at asking for help","playful and impulsive",
    "formal at work and chaotic everywhere else","independent and suspicious of easy answers","earnest, literal-minded and easily embarrassed",
    "charming but forgetful","ambitious and impatient with themselves","patient until someone wastes their time"
  ];
  const quirks = [
    "often edits a thought halfway through sending it","uses precise terminology but forgets ordinary words",
    "sends short messages and expects the other person to keep up","writes long explanations when nervous",
    "uses humor to deflect uncomfortable topics","rarely uses punctuation","carefully distinguishes facts from guesses",
    "changes their mind when given convincing evidence","asks blunt questions without intending to be rude",
    "is easily distracted by something happening nearby","has a habit of overexplaining practical details",
    "does not trust advice that sounds too polished","sometimes sends a follow-up correction"
  ];
  const situations = [
    ["My laptop keeps disconnecting from Wi-Fi, usually when I'm on a video call. I've restarted it twice and I'm getting nowhere.","Troubleshoot an intermittent connection.","They use a Windows laptop and need a reliable fix before tomorrow."],
    ["I need to write a message to someone I work with. I know what I want to say, but every version sounds harsher than I mean it.","Write a tactful workplace message.","They want to be direct without damaging the relationship."],
    ["I'm trying to understand a topic for class and the textbook explanation is making it harder, not easier.","Understand a difficult school topic.","They learn best from concrete examples and short explanations."],
    ["I've got an idea for a small project and I want someone to find the holes in it before I waste money.","Get critical feedback on a project idea.","They prefer honest criticism over encouragement."],
    ["Can you help me figure out why my monthly budget never seems to match what actually leaves my account?","Find a budgeting discrepancy.","They have irregular expenses and limited time to track them."],
    ["I have a recipe that keeps coming out wrong. The flavor is fine, but the texture is completely off.","Troubleshoot a cooking problem.","They have already tried changing the cooking time."],
    ["I'm looking at two job offers and the obvious choice isn't necessarily the right one.","Compare two job offers.","Schedule, stability and growth all matter to them."],
    ["I need help making sense of a confusing error message. I can paste it here if that helps.","Understand a technical error.","They can provide the exact error and relevant context."],
    ["I've been putting off organizing a messy folder of files. What's a sensible way to tackle it without losing anything?","Create a safe file-organization plan.","They are worried about accidentally deleting something important."],
    ["I want to get better at drawing, but practicing randomly isn't really getting me anywhere.","Build a practical art-practice routine.","They have limited time and dislike repetitive drills."],
    ["My landlord sent me a notice and I'm not sure what it actually requires me to do.","Understand a housing notice.","They need plain-language clarification and know their location's rules may matter."],
    ["I have a presentation coming up and the slides look like a wall of text.","Improve a presentation.","They want it clear and engaging without making it flashy."]
  ];
  const styles = ["plainspoken and concise","formal and exact","casual with occasional slang","fragmented, quick messages","thoughtful and detailed","dry and understated","enthusiastic and expressive","reserved and careful"];
  const age = 13 + Math.floor(Math.random() * 78);
  const name = pick(names) + " " + pick(surnames);
  const occupation = pick(occupations);
  const traitA = pick(traits), traitB = pick(traits), quirk = pick(quirks);
  const situation = pick(situations);
  const style = pick(styles);
  return {
    name, age, occupation,
    profile: "A " + age + "-year-old " + occupation + ". They are " + traitA + ", but also " + traitB + ". Their communication is " + style + "; " + quirk + ". Their reactions should follow their specific motives and temperament rather than a fixed customer archetype.",
    openingMessage: situation[0], speechStyle: style, mood: pick(["curious","stressed","focused","skeptical","hopeful","tired","excited","embarrassed"]),
    hiddenGoal: situation[1], contextFacts: [situation[2]], patience: 1 + Math.floor(Math.random() * 5),
    expertise: pick(["beginner","practical experience","well-informed hobbyist","professional experience","academic background","topic-specific expert"])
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

app.post("/api/customer-inbox/:id/reply", (req,res) => {
  const opened = world.openCustomerInboxItem(req.params.id);
  if (opened.error) return res.status(400).json({ error: opened.error });
  try {
    const conversation = createConversation(opened.profile);
    world.recordCustomer(opened.profile);
    res.json(conversation);
  } catch (error) {
    console.error("Could not open customer follow-up:", error);
    res.status(500).json({ error: "Couldn't open this customer conversation." });
  }
});
app.post("/api/customer-inbox/:id/read", (req,res) => {
  const result = world.markCustomerInboxRead(req.params.id);
  if (result.error) return res.status(404).json({ error: result.error });
  res.json(result);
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
app.post("/api/company/incidents/random", (_req,res)=>{const r=company.createIncident();res.json({...r,company:company.dashboard()});});
app.post("/api/company/incidents/:id/resolve", (req,res)=>{const r=company.resolveIncident(Number(req.params.id));if(r.error)return res.status(400).json(r);world.action("incident");res.json({...r,company:company.dashboard()});});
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
