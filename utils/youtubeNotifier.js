/**
 * youtubeNotifier.js
 * -----------------------------------------------------------------------
 * YouTube auto-notifier (v6.11, fancy embed v6.14).
 *
 * Polls the @vyntrixplays YouTube channel's public RSS feed every
 * 15 minutes and posts new videos to the channel named `youtube`
 * (fallback: `updates`) in every guild the bot is in.
 *
 * - No YouTube Data API, no API key. The RSS feed is public.
 * - No new npm dependencies: plain global fetch + small hand-rolled
 *   XML parsing (the feed is ~15 entries).
 * - Dedupe: the video ID is inserted into `posted_youtube_videos`
 *   BEFORE the embed is sent, so a crash or re-scan can never
 *   duplicate a post.
 * - First run (empty table): posts the single NEWEST video in the
 *   feed once, and marks ALL feed videos as seen — so #youtube has
 *   the latest video right away but the other old videos are never
 *   posted later. Only videos published after that seed get posted.
 * - A failed fetch or bad XML logs and skips — never crashes, never
 *   posts. A guild with neither a #youtube nor an #updates channel is
 *   skipped (logged), never crashed.
 * -----------------------------------------------------------------------
 */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const db = require('./database');
const { findChannelByName } = require('./channelLock');
const { findRoleByName } = require('./reactionRoles');

// The role whose members get pinged on every new upload. Resolved by
// NAME at runtime (normalised) — never hardcoded; missing role = post
// without the mention, never crash.
const YOUTUBE_PING_ROLE_NAME = '🎬 YouTube Ping';

// Verified 2026-12-01: @vyntrixplays, "Vyntrix Plays MLBB".
const YOUTUBE_CHANNEL_ID = 'UCk7KTYHqUTSG0k2BR8bdI6A';
const YOUTUBE_CHANNEL_NAME = 'Vyntrix Plays MLBB';
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${YOUTUBE_CHANNEL_ID}`;
const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const FETCH_TIMEOUT_MS = 10 * 1000; // 10 seconds
const EMBED_COLOR = 0xFF0000; // YouTube red

let pollTimer = null;

/**
 * Decode the handful of XML entities YouTube titles can contain.
 * @param {string} s
 * @returns {string}
 */
function decodeXmlEntities(s) {
  if (!s) return s;
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

/**
 * Parse the YouTube RSS feed (Atom) into a list of videos.
 * No XML library — the feed is small and its shape is fixed:
 *   <entry><yt:videoId>…</yt:videoId><title>…</title>
 *   <link rel="alternate" href="https://www.youtube.com/watch?v=…"/>
 *   <published>…</published><media:thumbnail url="…"/></entry>
 * Entries come newest-first. Malformed entries are skipped.
 * @param {string} xml
 * @returns {Array<{videoId:string, title:string, url:string, publishedAt:string|null, thumbnail:string|null}>}
 */
function parseFeed(xml) {
  if (!xml || typeof xml !== 'string') return [];
  const videos = [];
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  for (const entry of entries) {
    const videoId = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
    if (!videoId) continue;
    const title = decodeXmlEntities((entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
    const link = (entry.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/) || [])[1]
      || `https://www.youtube.com/watch?v=${videoId}`;
    const publishedAt = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || null;
    const thumbnail = (entry.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] || null;
    videos.push({ videoId, title, url: link, publishedAt, thumbnail });
  }
  return videos;
}

/**
 * Fetch the RSS feed XML. Throws on network error / non-2xx / empty body.
 * @returns {Promise<string>}
 */
async function fetchFeedXml() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(FEED_URL, {
      signal: controller.signal,
      headers: { 'User-Agent': 'VishwaBot/1.0 (YouTube RSS notifier)' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    if (!xml || !xml.includes('<feed')) throw new Error('Feed XML is empty or not an Atom feed');
    return xml;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Build the "new video" embed — fancier than the plain v6.11 version:
 * red, big thumbnail, channel field, and a "New video from Vyntrix
 * Plays MLBB" line in the description.
 * @param {{videoId:string, title:string, url:string, publishedAt:string|null, thumbnail:string|null}} video
 * @returns {EmbedBuilder}
 */
function buildVideoEmbed(video) {
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle(video.title || 'New video')
    .setURL(video.url)
    .setDescription(
      `🎬 **New video from Vyntrix Plays MLBB is out!**\n` +
      `Fresh MLBB leaks, guides & event news — don't miss it! 👀\n\n` +
      `[▶ Watch on YouTube](${video.url})`
    )
    .setAuthor({ name: `▶ ${YOUTUBE_CHANNEL_NAME}` })
    .addFields(
      { name: '📺 Channel', value: YOUTUBE_CHANNEL_NAME, inline: true },
      { name: '🔔 Never miss a video', value: 'React in #role-pick to get the YouTube Ping role!', inline: true }
    )
    .setFooter({ text: 'Vyntrix Plays MLBB • New upload • MLBB Advance Server, guides & free skins' });
  if (video.publishedAt) {
    const ts = Date.parse(video.publishedAt);
    if (!Number.isNaN(ts)) embed.setTimestamp(new Date(ts));
  }
  if (video.thumbnail) embed.setImage(video.thumbnail);
  return embed;
}

/**
 * Build the "▶️ Watch Now" link button row for a video.
 * @param {{url:string}} video
 * @returns {ActionRowBuilder[]}
 */
function buildVideoComponents(video) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('▶️ Watch Now')
      .setStyle(ButtonStyle.Link)
      .setURL(video.url)
  );
  return [row];
}

/**
 * Build the full message payload for one video in one guild: the
 * YouTube Ping role mention (when the role exists), the fancy embed,
 * and the Watch Now button — one message per video, no spam.
 * @param {import('discord.js').Guild} guild
 * @param {{videoId:string, title:string, url:string, publishedAt:string|null, thumbnail:string|null}} video
 * @returns {{content:string, embeds:EmbedBuilder[], components:ActionRowBuilder[]}}
 */
function buildVideoMessage(guild, video) {
  let content = '🎬 **New video just dropped!**';
  try {
    const pingRole = findRoleByName(guild, YOUTUBE_PING_ROLE_NAME);
    if (pingRole) content = `<@&${pingRole.id}> 🎬 **New video just dropped!**`;
  } catch (err) {
    console.warn(`[YouTube] Could not resolve ping role "${YOUTUBE_PING_ROLE_NAME}":`, err.message);
  }
  return {
    content,
    embeds: [buildVideoEmbed(video)],
    components: buildVideoComponents(video)
  };
}

/**
 * Find the target channel for a guild: `youtube` first (normalised, so
 * a stylised name still matches), then `updates`. Returns null when
 * neither exists.
 * @param {import('discord.js').Guild} guild
 * @returns {import('discord.js').TextChannel|null}
 */
function findTargetChannel(guild) {
  const channel = findChannelByName(guild, 'youtube') || findChannelByName(guild, 'updates');
  if (!channel || typeof channel.isTextBased !== 'function' || !channel.isTextBased()) return null;
  return channel;
}

/**
 * Post one video's embed to the target channel of every guild the bot
 * is in. Returns true when it was posted in at least one guild.
 * @param {import('discord.js').Client} client
 * @param {{videoId:string, title:string, url:string, publishedAt:string|null, thumbnail:string|null}} video
 * @returns {Promise<boolean>}
 */
async function postVideoToGuilds(client, video) {
  let postedAnywhere = false;
  for (const [, guild] of client.guilds.cache) {
    try {
      const channel = findTargetChannel(guild);
      if (!channel) {
        console.warn(`[YouTube] No #youtube or #updates channel in "${guild.name}", skipping video ${video.videoId} there.`);
        continue;
      }
      await channel.send(buildVideoMessage(guild, video));
      postedAnywhere = true;
    } catch (err) {
      console.error(`[YouTube] Failed to post video ${video.videoId} in "${guild.name}":`, err.message);
    }
  }
  return postedAnywhere;
}

/**
 * Pick the newest video in a feed by published date. Entries with a
 * missing/unparseable date sort last; the feed itself is newest-first,
 * so ties keep feed order (stable sort).
 * @param {Array<{videoId:string, publishedAt:string|null}>} videos
 * @returns {{videoId:string, publishedAt:string|null}|null}
 */
function newestVideo(videos) {
  if (!videos || videos.length === 0) return null;
  const ts = (v) => {
    const t = v.publishedAt ? Date.parse(v.publishedAt) : NaN;
    return Number.isNaN(t) ? -Infinity : t;
  };
  return [...videos].sort((a, b) => ts(b) - ts(a))[0];
}

/**
 * One poll: fetch the feed, post the newest video once on first run,
 * otherwise post each unseen video once (marked BEFORE posting).
 *
 * @param {import('discord.js').Client} client
 * @param {() => Promise<string>} [fetchXmlFn] - injectable fetcher for tests
 * @returns {Promise<{posted:number, seeded:number, skipped:number}>}
 */
async function checkFeed(client, fetchXmlFn) {
  const fetchXml = fetchXmlFn || fetchFeedXml;
  let xml;
  try {
    xml = await fetchXml();
  } catch (err) {
    console.error('[YouTube] Feed fetch failed, skipping this poll:', err.message);
    return { posted: 0, seeded: 0, skipped: 0 };
  }

  let videos;
  try {
    videos = parseFeed(xml);
  } catch (err) {
    console.error('[YouTube] Feed parse failed, skipping this poll:', err.message);
    return { posted: 0, seeded: 0, skipped: 0 };
  }
  if (videos.length === 0) {
    console.warn('[YouTube] Feed parsed but contained no videos, skipping this poll.');
    return { posted: 0, seeded: 0, skipped: 0 };
  }

  // First run: the table is empty — post ONLY the single newest video
  // once, and mark ALL feed videos as seen so the other old videos are
  // never posted later. Only videos published AFTER this seed get
  // posted on later polls.
  const isFirstRun = db.postedYoutubeVideos.count() === 0;
  if (isFirstRun) {
    const latest = newestVideo(videos);
    for (const video of videos) {
      db.postedYoutubeVideos.mark(video.videoId, video.title, video.publishedAt);
    }
    if (!latest) {
      console.warn('[YouTube] First run — no newest video found, seeded only.');
      return { posted: 0, seeded: videos.length, skipped: 0 };
    }
    const postedAnywhere = await postVideoToGuilds(client, latest);
    if (postedAnywhere) {
      console.log(`[YouTube] First run — posted latest video once ("${latest.title}") and seeded ${videos.length} video(s).`);
      return { posted: 1, seeded: videos.length, skipped: 0 };
    }
    console.warn('[YouTube] First run — latest video could not be posted anywhere, but all videos were seeded.');
    return { posted: 0, seeded: videos.length, skipped: 0 };
  }

  let posted = 0;
  let skipped = 0;
  // Oldest first, so if several new videos land in one poll they are
  // posted in publishing order.
  for (const video of [...videos].reverse()) {
    if (db.postedYoutubeVideos.has(video.videoId)) {
      skipped += 1;
      continue;
    }
    // Mark BEFORE posting: a crash or re-scan can never duplicate it.
    db.postedYoutubeVideos.mark(video.videoId, video.title, video.publishedAt);

    if (await postVideoToGuilds(client, video)) posted += 1;
  }
  if (posted > 0) console.log(`[YouTube] Posted ${posted} new video(s).`);
  return { posted, seeded: 0, skipped };
}

/**
 * Start the 15-minute poller. Safe to call once from ready.js; a second
 * call replaces the timer instead of stacking one. Runs an immediate
 * first check on startup (which posts the latest video once on first
 * run), then every 15 minutes.
 * @param {import('discord.js').Client} client
 */
function start(client) {
  if (pollTimer) clearInterval(pollTimer);
  checkFeed(client).catch((err) => {
    console.error('[YouTube] Initial check failed:', err.message);
  });
  pollTimer = setInterval(() => {
    checkFeed(client).catch((err) => {
      console.error('[YouTube] Scheduled check failed:', err.message);
    });
  }, POLL_INTERVAL_MS);
  if (pollTimer.unref) pollTimer.unref();
  console.log(`[YouTube] Notifier started — polling ${YOUTUBE_CHANNEL_NAME} (${YOUTUBE_CHANNEL_ID}) every 15 minutes.`);
}

module.exports = {
  YOUTUBE_CHANNEL_ID,
  YOUTUBE_CHANNEL_NAME,
  FEED_URL,
  POLL_INTERVAL_MS,
  parseFeed,
  fetchFeedXml,
  buildVideoEmbed,
  buildVideoComponents,
  buildVideoMessage,
  findTargetChannel,
  newestVideo,
  postVideoToGuilds,
  checkFeed,
  start
};
