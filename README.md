# Assistant Life Simulator

A browser-based life and career simulator where you play the AI assistant. Meet an endless variety of fictional users, respond in your own words, build a reputation, earn credits, and invest in model upgrades.

> This is an independent fictional game inspired by AI assistant products. It is not an official OpenAI product, does not simulate actual employees, and uses fictional users and fictional in-game currency.

## Current foundation

- Dark, ChatGPT-inspired chat interface with conversation history.
- Gemini-powered generation of fictional users and natural conversational reactions.
- No fixed personality roster: the user generator is explicitly allowed to invent any believable personality.
- SQLite persistence for conversations, messages, reviews, upgrades, and career stats.
- Basic economy, reputation, trust, and an upgrade shop.
- Local fallback user generation when no Gemini API key is configured.

## Requirements

- Node.js 20 or newer
- A Gemini API key for dynamic NPC generation (optional for the initial local fallback)

## Run locally

1. Install Node.js 20+.
2. Clone this repository.
3. In the project folder, run:

   ```bash
   npm install
   ```

4. Copy `.env.example` to `.env` and add your Gemini API key.
5. Start the game:

   ```bash
   npm start
   ```

6. Open http://localhost:3000.

For development with automatic server restarts, use `npm run dev`.

## Security

- Never commit your real `.env` file or API key.
- The Gemini API key is only read by the server.
- The included `.gitignore` excludes secrets, dependencies, and the local SQLite database.

## Roadmap

- [x] Initial web application and chat UI
- [x] Dynamic Gemini user/personality generation
- [x] Persistent conversations and message history
- [x] Starter economy and upgrade catalog
- [ ] User-controlled conversation endings and genuine review generation
- [ ] More complete model-generation research and deployment system
- [ ] Management inbox, performance audits, and career events
- [ ] User return scheduling, long-term memories, and retention
- [ ] Operating costs, subscriptions, refunds, and enterprise customers
- [ ] Conversation streaming and richer chat interactions

## Project structure

- `server.js` — Express API and static hosting
- `src/database.js` — SQLite schema and initialization
- `src/engine.js` — game state, economy, conversations, and upgrades
- `src/gemini.js` — Gemini-powered fictional user simulation
- `public/` — browser interface
