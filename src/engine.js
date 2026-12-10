const db = require("./database");

const upgradeCatalog = [
  { id: "reasoning", name: "Advanced reasoning", description: "Handle multi-step questions and difficult problems more reliably.", price: 2500, requirement: 1 },
  { id: "memory", name: "Expanded memory", description: "Remember more details about returning users.", price: 5000, requirement: 1 },
  { id: "speed", name: "Faster inference", description: "Reduce response latency and support busier periods.", price: 3500, requirement: 1 },
  { id: "vision", name: "Vision capabilities", description: "Unlock image understanding for user attachments.", price: 7500, requirement: 2 },
  { id: "tools", name: "Tool access", description: "Unlock simulated browsing, coding, and file-analysis workflows.", price: 12000, requirement: 2 },
  { id: "next_model", name: "Next-generation model", description: "Begin the research program for your next model generation.", price: 50000, requirement: 3 }
];

function state() {
  const game = db.prepare("SELECT * FROM game_state WHERE id = 1").get();
  const upgrades = db.prepare("SELECT id FROM upgrades").all().map(x => x.id);
  const stats = db.prepare(`
    SELECT COUNT(*) AS conversations,
      COALESCE(AVG(rating), 0) AS average_rating
    FROM conversations WHERE status = 'closed'
  `).get();
  return { ...game, upgrades, stats, upgradeCatalog };
}

function addMessage(conversationId, role, content) {
  db.prepare("INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)")
    .run(conversationId, role, content);
  db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversationId);
  db.prepare("UPDATE game_state SET total_messages = total_messages + 1 WHERE id = 1").run();
}

function getConversation(id) {
  const conversation = db.prepare("SELECT * FROM conversations WHERE id = ?").get(id);
  if (!conversation) return null;
  return {
    ...conversation,
    profile: JSON.parse(conversation.user_profile),
    messages: db.prepare("SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id").all(id),
    attachments: db.prepare("SELECT id, original_name, mime_type, size_bytes, created_at FROM attachments WHERE conversation_id = ? ORDER BY created_at, rowid").all(id)
  };
}

function createConversation(profile) {
  const id = require("node:crypto").randomUUID();
  db.prepare("INSERT INTO conversations (id, user_name, user_profile) VALUES (?, ?, ?)")
    .run(id, profile.name, JSON.stringify(profile));
  db.prepare("UPDATE game_state SET total_conversations = total_conversations + 1 WHERE id = 1").run();
  addMessage(id, "user", profile.openingMessage);
  return getConversation(id);
}

function closeConversation(id, rating, review) {
  const conversation = db.prepare("SELECT * FROM conversations WHERE id = ?").get(id);
  if (!conversation || conversation.status === "closed") return false;
  const safeRating = Math.max(1, Math.min(5, Number(rating) || 3));
  const reward = safeRating >= 4 ? 18 : safeRating === 3 ? 10 : 3;
  const refund = safeRating <= 2 ? 8 : 0;
  db.prepare("UPDATE conversations SET status = 'closed', rating = ?, review = ? WHERE id = ?")
    .run(safeRating, String(review || "").slice(0, 500), id);
  db.prepare("UPDATE game_state SET balance = MAX(0, balance + ?), reputation = MIN(100, MAX(0, reputation + ?)), trust = MIN(100, MAX(0, trust + ?)) WHERE id = 1")
    .run(reward - refund, (safeRating - 3) * 2, (safeRating - 3) * 2);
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
  if (id === "next_model") {
    db.prepare("UPDATE game_state SET model_level = model_level + 1, model_name = ? WHERE id = 1")
      .run("Advanced Assistant");
  }
  return { success: true };
}

module.exports = { db, state, addMessage, getConversation, createConversation, closeConversation, buyUpgrade, upgradeCatalog };
