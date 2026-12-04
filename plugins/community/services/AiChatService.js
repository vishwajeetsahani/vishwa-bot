/**
 * AiChatService.js — Vishwa Bot v6.37
 * -----------------------------------------------------------------------
 * A small AI that replies when someone talks to the bot.
 *
 * Trigger (user's pick, 3 Dec 2026): the bot replies when a member
 * MENTIONS it (@vishwa Bot) or REPLIES to one of its messages. It
 * never replies to anyone's ordinary chat — only when spoken to.
 *
 * The reply itself comes from Google Gemini (free tier) — the bot
 * sends the member's message to the Gemini API and replies with what
 * it says. The bot cannot think on its own; the API key is the
 * "brain". The key comes from the Wispbyte env var GEMINI_API_KEY
 * (set by the user in the Wispbyte panel; get a free key at
 * aistudio.google.com — no card needed). No key -> the bot stays
 * silent and logs a warning (it never replies "I need my key" — that
 * would spam every mention).
 *
 * "Little reply, not much": the prompt tells Gemini to answer in 1-2
 * short sentences, maxOutputTokens is capped at 80, and the reply is
 * truncated to 300 characters. A per-user 10s cooldown stops one
 * person spamming the bot (and protects the free tier: 15 req/min).
 * If the API call fails, the bot answers with a short fallback line
 * instead of staying silent, so the member knows it heard them.
 *
 * v6.40 (4 Dec 2026): jokes on demand. The scheduled jokes are gone
 * (FunService no longer posts them), so when a member asks the bot
 * for a joke — "tell me a joke", "a joke please" — the reply comes
 * from Gemini with a joke-specific prompt, written fresh each time
 * instead of picked from a fixed bank, so it is not the same joke
 * every time. Detection is the word "joke" (or "jokes") in the
 * message; everything else uses the normal prompt.
 *
 * Scope: Vyntrix Plays ONLY (FUN_GUILD_ID). No DMs, no #verify
 * (the bot never chats there — it is the trap channel), no bots, no
 * commands (! or /). One message in, one reply out — stateless, no
 * conversation history.
 * -----------------------------------------------------------------------
 */

const FUN_GUILD_ID = '1529107655573110844';
const GEMINI_MODEL = 'gemini-2.0-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const REPLY_COOLDOWN_MS = 10 * 1000; // per user
const MAX_REPLY_CHARS = 300;
const MAX_OUTPUT_TOKENS = 80;

const SYSTEM_PROMPT = [
  'You are Vishwa Bot, a fun and friendly Mobile Legends: Bang Bang',
  '(MLBB) Discord bot in the Vyntrix Plays server.',
  'Reply in SHORT, casual English — 1 or 2 sentences at most, never',
  'more. Be playful and MLBB-flavoured when it fits (heroes, ranks,',
  'the Lord, Retribution). Never write a long answer. If you do not',
  'know something, say so briefly and keep it fun.',
].join(' ');

// v6.40: when a member asks for a joke, this prompt replaces the
// normal one. Gemini writes a FRESH joke each time — never a canned
// line, never one from a list — so asking again gives a different
// joke. Still 1–2 sentences, MLBB-flavoured.
const JOKE_SYSTEM_PROMPT = [
  'You are Vishwa Bot, a fun and friendly Mobile Legends: Bang Bang',
  '(MLBB) Discord bot in the Vyntrix Plays server.',
  'Tell a SHORT, original, funny MLBB joke — 1 or 2 sentences at',
  'most, never more. Make up a NEW joke every time; never repeat a',
  'joke you have told before and never quote a famous joke. Keep it',
  'playful and MLBB-flavoured (heroes, ranks, the Lord, Retribution,',
  'feeding, lag). Just the joke — no intro, no explanation.',
].join(' ');

// v6.40: the word "joke" (or "jokes") anywhere in the message means
// the member wants a joke. "joking" does not match — the word
// boundary after "joke" keeps it out.
const JOKE_REQUEST_RE = /\bjokes?\b/i;

const FALLBACK_REPLIES = [
  'Hmm, my brain lagged — try again in a sec!',
  'Oof, I lost that thought. Say it again?',
  'My AI had a lag spike. One more time?',
];

// A fetch implementation. Node 22 has a global fetch; the harness
// injects its own through setFetch so no network is needed in tests.
let fetchImpl = typeof fetch === 'function' ? fetch : null;

class AiChatService {
  constructor() {
    this.cooldowns = new Map(); // userId -> last reply timestamp
    this._noKeyWarned = false;
  }

  isFunGuild(guildId) {
    return guildId === FUN_GUILD_ID;
  }

  // Test seam: replace the fetch used for the Gemini call.
  setFetch(fn) {
    fetchImpl = fn;
  }

  // True when the message is talking TO the bot: it mentions the bot,
  // or it is a reply to one of the bot's own messages.
  async isTalkingToBot(message, client) {
    if (!message || !client || !client.user) return false;
    if (message.mentions && message.mentions.has && message.mentions.has(client.user)) return true;
    if (message.reference && message.reference.messageId) {
      try {
        const ref = await message.fetchReference();
        if (ref && ref.author && ref.author.id === client.user.id) return true;
      } catch {
        return false; // the message it replied to is gone — not the bot
      }
    }
    return false;
  }

  // The member's text with the bot mention stripped out, so Gemini
  // sees the clean message.
  cleanText(message, client) {
    let text = (message.content || '').trim();
    if (client && client.user) {
      text = text.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim();
    }
    return text;
  }

  async askGemini(userText, username, systemPrompt = SYSTEM_PROMPT) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      if (!this._noKeyWarned) {
        this._noKeyWarned = true;
        console.warn('[AiChat] No GEMINI_API_KEY set — AI replies are off. Add it in Wispbyte (env var GEMINI_API_KEY).');
      }
      return null;
    }
    if (!fetchImpl) {
      console.error('[AiChat] No fetch available — cannot call Gemini.');
      return null;
    }
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts: [{ text: `${username} says: ${userText}` }] }],
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.9 },
    };
    let res;
    try {
      res = await fetchImpl(`${GEMINI_URL}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      console.error('[AiChat] Gemini request failed:', err.message);
      return null;
    }
    if (!res.ok) {
      console.error(`[AiChat] Gemini returned ${res.status} — check the API key and the free-tier limit.`);
      return null;
    }
    let data;
    try {
      data = await res.json();
    } catch (err) {
      console.error('[AiChat] Gemini returned bad JSON:', err.message);
      return null;
    }
    const text = data
      && data.candidates && data.candidates[0]
      && data.candidates[0].content && data.candidates[0].content.parts
      && data.candidates[0].content.parts[0]
      && data.candidates[0].content.parts[0].text;
    if (!text || !String(text).trim()) return null;
    const clean = String(text).trim();
    return clean.length > MAX_REPLY_CHARS ? clean.slice(0, MAX_REPLY_CHARS - 1).trimEnd() + '…' : clean;
  }

  async onMessage(message) {
    try {
      if (!message || message.author.bot) return;
      if (!message.guild || !this.isFunGuild(message.guild.id)) return;
      if (message.channel.type === 1) return; // DMs
      const name = message.channel && message.channel.name ? message.channel.name.toLowerCase() : '';
      if (name === 'verify') return; // never chat in #verify
      const content = (message.content || '').trim();
      if (!content) return;
      if (content.startsWith('!') || content.startsWith('/')) return; // commands
      const client = message.client;
      if (!(await this.isTalkingToBot(message, client))) return;
      const text = this.cleanText(message, client);
      if (!text) return; // just a bare mention, nothing to answer
      const now = Date.now();
      const last = this.cooldowns.get(message.author.id) || 0;
      if (now - last < REPLY_COOLDOWN_MS) return; // one reply per 10s per person
      this.cooldowns.set(message.author.id, now);
      const username = message.author.username || message.author.tag || 'someone';
      // v6.40: a joke request gets the joke prompt, so Gemini writes
      // a fresh joke instead of a normal reply.
      const wantsJoke = JOKE_REQUEST_RE.test(text);
      let reply = null;
      if (process.env.GEMINI_API_KEY) {
        reply = await this.askGemini(text, username, wantsJoke ? JOKE_SYSTEM_PROMPT : SYSTEM_PROMPT);
        if (!reply) {
          reply = FALLBACK_REPLIES[Math.floor(Math.random() * FALLBACK_REPLIES.length)];
        }
      }
      if (!reply) return;
      await message.reply(reply);
      console.log(`[AiChat] Replied to ${username} in #${message.channel.name}.`);
    } catch (err) {
      console.error('[AiChat] onMessage failed:', err.message);
    }
  }
}

module.exports = new AiChatService();
module.exports.AiChatService = AiChatService;
module.exports.FUN_GUILD_ID = FUN_GUILD_ID;
module.exports.GEMINI_MODEL = GEMINI_MODEL;
module.exports.SYSTEM_PROMPT = SYSTEM_PROMPT;
module.exports.JOKE_SYSTEM_PROMPT = JOKE_SYSTEM_PROMPT;
module.exports.JOKE_REQUEST_RE = JOKE_REQUEST_RE;
module.exports.FALLBACK_REPLIES = FALLBACK_REPLIES;
module.exports.REPLY_COOLDOWN_MS = REPLY_COOLDOWN_MS;
module.exports.MAX_REPLY_CHARS = MAX_REPLY_CHARS;
