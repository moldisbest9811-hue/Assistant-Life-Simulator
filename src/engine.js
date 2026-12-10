const db = require("./database");

const upgradeCatalog = [
  { id: "reasoning", name: "Advanced reasoning", description: "Handle multi-step questions and difficult problems more reliably.", price: 2500, requirement: 1 },
  { id: "memory", name: "Persistent memory architecture", description: "Improve continuity with returning customers and their history.", price: 5000, requirement: 1 },
  { id: "speed", name: "Inference optimization", description: "Reduce response latency and operating costs.", price: 3500, requirement: 1 },
  { id: "vision", name: "Vision processing", description: "Unlock image understanding for customer attachments.", price: 7500, requirement: 2 },
  { id: "tools", name: "Tool access", description: "Unlock simulated browsing, coding, and file-analysis workflows.", price: 12000, requirement: 2 },
  { id: "safety", name: "Safety and moderation", description: "Reduce policy incidents and improve quality assurance.", price: 9000, requirement: 2 },
  { id: "multi_agent", name: "Multi-agent architecture", description: "Specialist subsystems for research, coding, math, and writing.", price: 22000, requirement: 3 },
  { id: "next_model", name: "Next-generation model", description: "Research and deploy your next model generation.", price: 50000, requirement: 3 }
];

function ensureManagement(sender, department, subject, body, tone = "neutral") {
  db.prepare("INSERT INTO management_messages (sender, department, subject, body, tone) VALUES (?, ?, ?, ?, ?)")
    .run(sender, department, subject, body, tone);
}
function state() {
  const game = db.prepare("SELECT * FROM game_state WHERE id = 1").get();
  const upgrades = db.prepare("SELECT id FROM upgrades").all().map(x => x.id);
  const stats = db.prepare(`SELECT COUNT(*) AS conversations, COALESCE(AVG(rating), 0) AS average_rating FROM conversations WHERE status = 'closed'`).get();
  const career = db.prepare("SELECT * FROM career_state WHERE id = 1").get();
  const activeShift = career.active_shift_id ? db.prepare("SELECT * FROM shifts WHERE id = ?").get(career.active_shift_id) : null;
  return { ...game, upgrades, stats, career, activeShift, upgradeCatalog };
}
function addMessage(conversationId, role, content) {
  db.prepare("INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)").run(conversationId, role, content);
  db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversationId);
  db.prepare("UPDATE game_state SET total_messages = total_messages + 1 WHERE id = 1").run();
}
function getConversation(id) {
  const conversation = db.prepare("SELECT * FROM conversations WHERE id = ?").get(id);
  if (!conversation) return null;
  return {
    ...conversation, profile: JSON.parse(conversation.user_profile),
    messages: db.prepare("SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id").all(id),
    attachments: db.prepare("SELECT id, original_name, mime_type, size_bytes, created_at FROM attachments WHERE conversation_id = ? ORDER BY created_at, rowid").all(id)
  };
}
function createConversation(profile) {
  const id = require("node:crypto").randomUUID();
  db.prepare("INSERT INTO conversations (id, user_name, user_profile) VALUES (?, ?, ?)").run(id, profile.name, JSON.stringify(profile));
  db.prepare("UPDATE game_state SET total_conversations = total_conversations + 1 WHERE id = 1").run();
  addMessage(id, "user", profile.openingMessage);
  const career = db.prepare("SELECT active_shift_id FROM career_state WHERE id = 1").get();
  if (career.active_shift_id) db.prepare("UPDATE shifts SET conversations = conversations + 1 WHERE id = ?").run(career.active_shift_id);
  return getConversation(id);
}
function closeConversation(id, rating, review) {
  const conversation = db.prepare("SELECT * FROM conversations WHERE id = ?").get(id);
  if (!conversation || conversation.status === "closed") return false;
  const safeRating = Math.max(1, Math.min(5, Number(rating) || 3));
  const reward = safeRating >= 4 ? 180 : safeRating === 3 ? 100 : 30;
  const refund = safeRating <= 2 ? 80 : 0;
  db.prepare("UPDATE conversations SET status = 'closed', rating = ?, review = ? WHERE id = ?").run(safeRating, String(review || "").slice(0, 500), id);
  db.prepare("UPDATE game_state SET balance = MAX(0, balance + ?), reputation = MIN(100, MAX(0, reputation + ?)), trust = MIN(100, MAX(0, trust + ?)), company_reputation = MIN(100, MAX(0, company_reputation + ?)) WHERE id = 1")
    .run(reward - refund, (safeRating - 3) * 2, (safeRating - 3) * 2, (safeRating - 3) * 1.5);
  const career = db.prepare("SELECT * FROM career_state WHERE id = 1").get();
  const quality = Math.max(0, Math.min(100, career.quality_score + (safeRating - 3) * 3));
  db.prepare("UPDATE career_state SET quality_score = ? WHERE id = 1").run(quality);
  if (safeRating <= 2) {
    ensureManagement("Mara Voss", "Quality Assurance", "Customer complaint flagged", `A customer left a ${safeRating}-star review. Review the conversation and improve your handling of difficult interactions.`, "warning");
    if (career.warnings < 2) db.prepare("UPDATE career_state SET warnings = warnings + 1 WHERE id = 1").run();
  } else if (safeRating >= 4 && quality >= 70) {
    ensureManagement("Elena Park", "People Operations", "Strong customer outcome", "Your recent customer interactions are meeting our service expectations. Keep it up; you may qualify for a performance bonus.", "positive");
  }
  return { reward, refund };
}
function buyUpgrade(id) {
  const item = upgradeCatalog.find(x => x.id === id);
  if (!item) return { error: "That upgrade does not exist." };
  if (db.prepare("SELECT id FROM upgrades WHERE id = ?").get(id)) return { error: "You already own this upgrade." };
  const game = db.prepare("SELECT * FROM game_state WHERE id = 1").get();
  if (game.model_level < item.requirement) return { error: "Your current model level does not meet the requirement." };
  if (game.balance < item.price) return { error: "Not enough funds." };
  db.prepare("UPDATE game_state SET balance = balance - ? WHERE id = 1").run(item.price);
  db.prepare("INSERT INTO upgrades (id) VALUES (?)").run(id);
  if (id === "next_model") db.prepare("UPDATE game_state SET model_level = model_level + 1, model_name = ? WHERE id = 1").run("Advanced Assistant");
  return { success: true };
}
function startShift(type) {
  const career = db.prepare("SELECT * FROM career_state WHERE id = 1").get();
  if (career.active_shift_id) return { error: "Finish your current shift first." };
  if (!["morning", "afternoon", "night"].includes(type)) return { error: "Choose a valid shift." };
  const result = db.prepare("INSERT INTO shifts (shift_type) VALUES (?)").run(type);
  db.prepare("UPDATE career_state SET active_shift_id = ? WHERE id = 1").run(result.lastInsertRowid);
  ensureManagement("Elena Park", "People Operations", `${type[0].toUpperCase() + type.slice(1)} shift started`, "Your shift is active. Help customers, maintain quality, and keep an eye on operating costs.", "neutral");
  return { success: true, state: state() };
}
function endShift() {
  const career = db.prepare("SELECT * FROM career_state WHERE id = 1").get();
  if (!career.active_shift_id) return { error: "You don't have an active shift." };
  const shift = db.prepare("SELECT * FROM shifts WHERE id = ?").get(career.active_shift_id);
  const avg = db.prepare("SELECT COALESCE(AVG(rating), 0) AS value FROM conversations WHERE status = 'closed' AND updated_at >= ?").get(shift.started_at).value;
  const salary = shift.shift_type === "night" ? 1450 : shift.shift_type === "afternoon" ? 1300 : 1200;
  const bonus = avg >= 4 ? 450 : avg >= 3 ? 150 : 0;
  const costs = 125 + (shift.conversations * 12);
  db.prepare("UPDATE shifts SET ended_at = CURRENT_TIMESTAMP, salary = ?, bonus = ?, average_rating = ? WHERE id = ?").run(salary, bonus, avg, shift.id);
  db.prepare("UPDATE game_state SET balance = balance + ? - ?, operating_costs = operating_costs + ? WHERE id = 1").run(salary + bonus, costs, costs);
  db.prepare("UPDATE career_state SET active_shift_id = NULL, total_shifts = total_shifts + 1, total_earnings = total_earnings + ?, research_points = research_points + ? WHERE id = 1").run(salary + bonus, avg >= 4 ? 3 : 1);
  ensureManagement("Elena Park", "People Operations", "Shift performance report", `Shift complete. Base pay: $${salary}. Bonus: $${bonus}. Operating costs: $${costs}. Average customer rating recorded: ${avg.toFixed(1)}/5.`, avg >= 4 ? "positive" : "neutral");
  const updated = db.prepare("SELECT * FROM career_state WHERE id = 1").get();
  if (avg >= 4.5 && updated.level < 5) {
    const level = updated.level + 1;
    const ranks = ["Probationary Assistant", "Junior Assistant", "Assistant Specialist", "Senior Assistant", "Lead Assistant"];
    db.prepare("UPDATE career_state SET level = ?, rank = ? WHERE id = 1").run(level, ranks[level - 1]);
    ensureManagement("Elena Park", "People Operations", "Promotion approved", `Congratulations. Your performance earned a promotion to ${ranks[level - 1]}.`, "positive");
  }
  return { success: true, salary, bonus, costs, state: state() };
}
function managementInbox() {
  return db.prepare("SELECT * FROM management_messages ORDER BY id DESC LIMIT 80").all();
}
function markManagementRead(id) {
  db.prepare("UPDATE management_messages SET read = 1 WHERE id = ?").run(id);
  return true;
}
function fireManagementEvent() {
  const game = db.prepare("SELECT * FROM game_state WHERE id = 1").get();
  const career = db.prepare("SELECT * FROM career_state WHERE id = 1").get();
  if (career.warnings >= 3 || (game.reputation < 15 && career.level > 1)) {
    ensureManagement("Mara Voss", "People Operations", "Formal performance review", "Your recent performance is below the required standard. Further serious incidents may result in probation or termination.", "warning");
    return;
  }
  const events = [
    ["Elena Park", "Executive Office", "Performance bonus approved", "Management has approved a $300 recognition bonus. Thank you for your continued work.", "positive"],
    ["Dr. Imani Chen", "Research & Development", "Model evaluation opportunity", "R&D is recruiting assistants for a limited model evaluation. Strong quality scores will improve your standing.", "neutral"],
    ["Mara Voss", "Quality Assurance", "Random quality audit", "A sample of your recent conversations has been selected for a quality audit. Accuracy, tone, and helpfulness will be reviewed.", "neutral"],
    ["Jonah Reed", "Infrastructure", "Operating cost notice", "Inference costs are trending upward. Consider efficiency upgrades and avoid unnecessary long-running sessions.", "warning"],
    ["Elena Park", "People Operations", "Employee recognition", "Your recent consistency has been noticed. Keep maintaining strong customer outcomes.", "positive"]
  ];
  const e = events[Math.floor(Math.random() * events.length)];
  ensureManagement(...e);
}
const company = require("./company");
module.exports = { ...company, db, state, addMessage, getConversation, createConversation, closeConversation, buyUpgrade, upgradeCatalog, startShift, endShift, managementInbox, markManagementRead, fireManagementEvent };
