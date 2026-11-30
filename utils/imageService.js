/**
 * imageService.js
 * -----------------------------------------------------------------------
 * Professional Welcome, Goodbye & Profile Image System (Vishwa Bot v2.0)
 *
 * Implements high-performance canvas-based image card rendering using
 * @napi-rs/canvas. Supports 15 theme presets, procedural patterns, custom
 * backgrounds, avatar positioning/borders/shadows, typography controls,
 * badge shapes/styles, card surface parameters, and accent colors.
 * -----------------------------------------------------------------------
 */

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const currencyService = require('./currencyService');

class ImageService {
  constructor() {
    // 15 Theme presets
    this.themes = {
      minimal: { bg: '#1E1F22', accent: '#8E9297', second: '#4F545C' },
      banner: { bg: '#18191C', accent: '#5865F2', second: '#404EED' },
      classic: { bg: '#2F3136', accent: '#7289DA', second: '#99AAB5' },
      modern: { bg: '#0F172A', accent: '#38BDF8', second: '#818CF8' },
      discord: { bg: '#36393F', accent: '#5865F2', second: '#EB459E' },
      neon: { bg: '#05050A', accent: '#FF007F', second: '#00FFFF' },
      glass: { bg: '#090D16', accent: '#A855F7', second: '#EC4899' },
      gaming: { bg: '#0D0E11', accent: '#00F0FF', second: '#9A00FF' },
      premium: { bg: '#111111', accent: '#D4AF37', second: '#F59E0B' },
      elegant: { bg: '#1A0B2E', accent: '#E0A96D', second: '#9333EA' },
      anime: { bg: '#FFF0F5', accent: '#FF73B9', second: '#FFC0CB' },
      cyber: { bg: '#020B14', accent: '#00FF66', second: '#00E5FF' },
      gradient: { bg: '#1E1B4B', accent: '#6366F1', second: '#EC4899' },
      dark_pro: { bg: '#09090B', accent: '#E4E4E7', second: '#27272A' },
      light_pro: { bg: '#FFFFFF', accent: '#0284C7', second: '#0EA5E9' }
    };

    // Backward compatibility theme accent lookup
    this.themeAccents = Object.fromEntries(
      Object.entries(this.themes).map(([k, v]) => [k, v.accent])
    );
  }

  /**
   * Generates a welcome card buffer.
   */
  async generateWelcomeCard(user, guild, options = {}) {
    return this.generateCard(user, guild, {
      ...options,
      cardType: 'WELCOME',
      defaultTagline: `Welcome to the server!`
    });
  }

  /**
   * Generates a goodbye card buffer.
   */
  async generateGoodbyeCard(user, guild, options = {}) {
    return this.generateCard(user, guild, {
      ...options,
      cardType: 'GOODBYE',
      defaultTagline: `Hope to see you again!`
    });
  }

  /**
   * Generates a dynamic card canvas buffer with comprehensive customization options.
   */
  async generateCard(user, guild, options = {}) {
    const {
      cardType = 'WELCOME',
      theme = 'minimal',
      bgType = 'theme',
      bgValue = 'discord',
      bgBlur = 0,
      overlayOpacity = 0.45,
      customText = '',
      subtitle,
      mode = 'dark',
      defaultTagline = 'Welcome!',

      // Avatar options
      avatarPosition = 'left', // 'left' | 'center' | 'right'
      avatarSize = 65,
      avatarBorderWidth = 4,
      avatarBorderColor,
      avatarShadow = true,

      // Typography options
      usernameFontSize = 32,
      usernameFontWeight = 'bold',
      usernameColor,
      usernameGlow = false,
      subtitleFont = 'sans-serif',
      subtitleSize = 18,
      subtitleColor,

      // Member Badge options
      badgeStyle = 'pill', // 'pill' | 'badge' | 'text' | 'none'
      badgeShape = 'rounded', // 'rounded' | 'square' | 'pill'
      badgeColor,

      // Card container options
      borderRadius = 16,
      padding = 20,
      cardShadow = true,
      transparency,

      // Accent colors
      primaryColor,
      secondaryColor
    } = options;

    const width = 700;
    const height = 350;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const themeScheme = this.themes[theme] || this.themes.minimal;
    const primaryAccent = primaryColor || avatarBorderColor || themeScheme.accent;
    const secondaryAccent = secondaryColor || themeScheme.second;

    const resolvedSubtitle = subtitle || customText || defaultTagline;
    const isDark = mode === 'dark';

    // 1. Draw Background Layer
    await this._drawBackground(ctx, width, height, bgType, bgValue, theme, mode, primaryAccent, secondaryAccent);

    // 2. Draw Glassmorphic Card Surface Overlay
    const surfaceOpacity = transparency !== undefined ? Number(transparency) : overlayOpacity;
    this._drawGlassOverlay(ctx, width, height, mode, surfaceOpacity, padding, cardShadow, primaryAccent);

    // 3. Draw Avatar
    const avatarCoords = await this._drawAvatar(ctx, user, {
      theme,
      position: avatarPosition,
      radius: Number(avatarSize) || 65,
      borderWidth: Number(avatarBorderWidth),
      borderColor: primaryAccent,
      shadow: avatarShadow,
      padding: Number(padding) || 20,
      width,
      height
    });

    // 4. Draw Typography & Badge
    this._drawTypography(ctx, width, height, cardType, user, guild, {
      theme,
      taglineText: resolvedSubtitle,
      mode,
      primaryAccent,
      secondaryAccent,
      position: avatarPosition,
      avatarCoords,
      usernameFontSize: Number(usernameFontSize) || 32,
      usernameFontWeight: usernameFontWeight || 'bold',
      usernameColor: usernameColor || (isDark ? '#FFFFFF' : '#0F1419'),
      usernameGlow,
      subtitleFont,
      subtitleSize: Number(subtitleSize) || 18,
      subtitleColor: subtitleColor || (isDark ? '#B9BBBE' : '#5C6E7E'),
      badgeStyle,
      badgeShape,
      badgeColor: badgeColor || primaryAccent,
      padding: Number(padding) || 20
    });

    // 5. Apply Rounded Corners Clipping on Output Canvas
    const finalRadius = Number(borderRadius);
    const roundedCanvas = createCanvas(width, height);
    const rCtx = roundedCanvas.getContext('2d');

    rCtx.beginPath();
    rCtx.roundRect(0, 0, width, height, Math.min(32, Math.max(0, finalRadius)));
    rCtx.clip();
    rCtx.drawImage(canvas, 0, 0);

    return roundedCanvas.toBuffer('image/png');
  }

  /**
   * Draws the background layer.
   */
  async _drawBackground(ctx, w, h, bgType, bgValue, theme, mode, primaryAccent, secondaryAccent) {
    if (bgType === 'color') {
      ctx.fillStyle = bgValue && bgValue.startsWith('#') ? bgValue : '#2F3136';
      ctx.fillRect(0, 0, w, h);
    } else if (bgType === 'gradient') {
      const parts = (bgValue || '').split(',');
      const color1 = parts[0] || primaryAccent || '#2F3136';
      const color2 = parts[1] || secondaryAccent || '#1E1F22';

      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, color1);
      grad.addColorStop(1, color2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if ((bgType === 'upload' || bgType === 'banner') && bgValue) {
      try {
        const img = await loadImage(bgValue);
        ctx.drawImage(img, 0, 0, w, h);
      } catch (err) {
        console.error('[ImageService] Failed to load custom background image, falling back to theme.', err.message);
        this._drawThemeBg(ctx, w, h, theme, mode, primaryAccent, secondaryAccent);
      }
    } else {
      this._drawThemeBg(ctx, w, h, theme, mode, primaryAccent, secondaryAccent);
    }
  }

  /**
   * Renders procedural patterns for all 15 themes.
   */
  _drawThemeBg(ctx, w, h, theme, mode, primaryAccent, secondaryAccent) {
    const isDark = mode === 'dark';
    const scheme = this.themes[theme] || this.themes.minimal;

    const bg = scheme.bg || (isDark ? '#1E1F22' : '#F2F3F5');
    const accent1 = primaryAccent || scheme.accent;
    const accent2 = secondaryAccent || scheme.second;

    // Base background fill
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Procedural Graphics per Theme
    if (theme === 'gaming' || theme === 'cyber') {
      // High-tech grid & circuit lines
      ctx.strokeStyle = theme === 'cyber' ? 'rgba(0, 255, 102, 0.08)' : 'rgba(0, 240, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 35) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 35) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    } else if (theme === 'anime') {
      // Soft Sakura radial aura
      const grad = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w / 1.5);
      grad.addColorStop(0, 'rgba(255, 115, 185, 0.25)');
      grad.addColorStop(1, 'rgba(255, 240, 245, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (theme === 'neon' || theme === 'glass') {
      // Glowing vibrant circles
      ctx.fillStyle = 'rgba(255, 0, 127, 0.12)';
      ctx.beginPath();
      ctx.arc(80, 80, 140, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(0, 255, 255, 0.1)';
      ctx.beginPath();
      ctx.arc(w - 80, h - 80, 160, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme === 'premium' || theme === 'elegant') {
      // Metallic luxury diagonal accent bands
      ctx.strokeStyle = theme === 'premium' ? 'rgba(212, 175, 55, 0.08)' : 'rgba(224, 169, 109, 0.08)';
      ctx.lineWidth = 24;
      ctx.beginPath();
      ctx.moveTo(-100, h);
      ctx.lineTo(w, -100);
      ctx.stroke();

      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-20, h + 50);
      ctx.lineTo(w + 100, 0);
      ctx.stroke();
    } else if (theme === 'banner') {
      // Top header color block
      const bannerGrad = ctx.createLinearGradient(0, 0, w, 0);
      bannerGrad.addColorStop(0, accent1);
      bannerGrad.addColorStop(1, accent2);
      ctx.fillStyle = bannerGrad;
      ctx.fillRect(0, 0, w, 110);
    } else if (theme === 'gradient') {
      // Rich diagonal multi-stop gradient
      const gGrad = ctx.createLinearGradient(0, 0, w, h);
      gGrad.addColorStop(0, accent1);
      gGrad.addColorStop(1, accent2);
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, 0, w, h);
    } else if (theme === 'modern') {
      // Modern polygon mesh lines
      ctx.fillStyle = 'rgba(56, 189, 248, 0.04)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, h * 0.7);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
    }
  }

  /**
   * Draws glassmorphic surface panel.
   */
  _drawGlassOverlay(ctx, w, h, mode, opacity, padding, cardShadow, primaryAccent) {
    const isDark = mode === 'dark';
    const fillAlpha = Math.min(1.0, Math.max(0.0, opacity));

    if (cardShadow) {
      ctx.shadowColor = primaryAccent;
      ctx.shadowBlur = 10;
    }

    ctx.fillStyle = isDark
      ? `rgba(0, 0, 0, ${fillAlpha})`
      : `rgba(255, 255, 255, ${fillAlpha})`;
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1.5;

    const pad = Math.min(40, Math.max(10, padding));
    ctx.beginPath();
    ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 14);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
  }

  /**
   * Renders the user avatar.
   */
  async _drawAvatar(ctx, user, config) {
    const { position, radius, borderWidth, borderColor, shadow, padding, width, height } = config;
    const rad = Math.min(85, Math.max(45, radius));

    let avatarX = 80;
    let avatarY = 175;

    if (position === 'center') {
      avatarX = width / 2;
      avatarY = padding + rad + 15;
    } else if (position === 'right') {
      avatarX = width - padding - rad - 25;
      avatarY = 175;
    } else {
      // left default
      avatarX = padding + rad + 15;
      avatarY = 175;
    }

    // Outer Border & Glow Ring
    if (borderWidth > 0) {
      if (shadow) {
        ctx.shadowColor = borderColor;
        ctx.shadowBlur = 12;
      }
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = borderWidth;
      ctx.beginPath();
      ctx.arc(avatarX, avatarY, rad + borderWidth / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Avatar Image Clipping
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, rad, 0, Math.PI * 2);
    ctx.clip();

    try {
      const avatarUrl = typeof user.displayAvatarURL === 'function'
        ? user.displayAvatarURL({ extension: 'png', size: 256 })
        : (user.avatar || user.displayAvatarURL || 'https://cdn.discordapp.com/embed/avatars/0.png');
      const avatarImg = await loadImage(avatarUrl);
      ctx.drawImage(avatarImg, avatarX - rad, avatarY - rad, rad * 2, rad * 2);
    } catch {
      ctx.fillStyle = '#4F545C';
      ctx.fillRect(avatarX - rad, avatarY - rad, rad * 2, rad * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold ${Math.round(rad * 0.7)}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const initial = user.username ? user.username.charAt(0).toUpperCase() : '?';
      ctx.fillText(initial, avatarX, avatarY);
    }

    ctx.restore();
    return { x: avatarX, y: avatarY, radius: rad };
  }

  /**
   * Draws text, custom subtitles, fonts, and member badge.
   */
  _drawTypography(ctx, w, h, cardType, user, guild, config) {
    const {
      primaryAccent,
      position,
      avatarCoords,
      usernameFontSize,
      usernameFontWeight,
      usernameColor,
      usernameGlow,
      subtitleFont,
      subtitleSize,
      subtitleColor,
      taglineText,
      badgeStyle,
      badgeShape,
      badgeColor
    } = config;

    const fontStack = `${subtitleFont}, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;

    let textStartX = 175;
    let align = 'left';
    let headerY = 110;
    let nameY = 145;
    let subY = 190;
    let badgeY = 230;

    if (position === 'center') {
      textStartX = w / 2;
      align = 'center';
      const startAfterAvatar = avatarCoords.y + avatarCoords.radius + 15;
      headerY = startAfterAvatar;
      nameY = startAfterAvatar + 28;
      subY = startAfterAvatar + 58;
      badgeY = startAfterAvatar + 88;
    } else if (position === 'right') {
      textStartX = 60;
      align = 'left';
    } else {
      textStartX = avatarCoords.x + avatarCoords.radius + 30;
      align = 'left';
    }

    ctx.textAlign = align;

    // 1. WELCOME / GOODBYE Header
    ctx.fillStyle = primaryAccent;
    ctx.font = `bold 22px ${fontStack}`;
    ctx.textBaseline = 'top';
    ctx.fillText(cardType, textStartX, headerY);

    // 2. Username
    if (usernameGlow) {
      ctx.shadowColor = primaryAccent;
      ctx.shadowBlur = 10;
    }
    ctx.fillStyle = usernameColor;
    const weight = usernameFontWeight === '900' ? '900' : (usernameFontWeight === 'normal' ? 'normal' : 'bold');
    ctx.font = `${weight} ${usernameFontSize}px ${fontStack}`;

    const maxUserLen = position === 'center' ? 22 : 16;
    const username = user.username.length > maxUserLen ? user.username.slice(0, maxUserLen - 2) + '...' : user.username;
    ctx.fillText(username, textStartX, nameY);
    ctx.shadowBlur = 0;

    // 3. Subtitle Tagline
    ctx.fillStyle = subtitleColor;
    ctx.font = `italic ${subtitleSize}px ${fontStack}`;
    const maxSubLen = position === 'center' ? 50 : 42;
    const sanitizedTagline = taglineText.length > maxSubLen ? taglineText.slice(0, maxSubLen - 3) + '...' : taglineText;
    ctx.fillText(sanitizedTagline, textStartX, subY);

    // 4. Member Badge (Pill/Badge)
    if (badgeStyle !== 'none') {
      const badgeText = `Member #${guild.memberCount}`;
      ctx.font = `bold 13px ${fontStack}`;
      const textW = ctx.measureText(badgeText).width;

      const pillW = textW + 24;
      const pillH = 28;
      let pillX = textStartX;
      if (align === 'center') {
        pillX = w / 2 - pillW / 2;
      }

      ctx.fillStyle = badgeColor;
      ctx.beginPath();
      const badgeRadius = badgeShape === 'square' ? 4 : (badgeShape === 'pill' ? 14 : 8);
      ctx.roundRect(pillX, badgeY, pillW, pillH, badgeRadius);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, pillX + pillW / 2, badgeY + pillH / 2);
    }
  }

  /**
   * Generates a gaming profile card PNG buffer.
   */
  async generateProfileCard(user, guild, profileData) {
    const width = 800;
    const height = 400;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const fontStack = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#120C1F');
    bgGrad.addColorStop(1, '#08080C');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(25, 25, 185, 350, 15);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.roundRect(230, 25, 545, 350, 15);
    ctx.fill();
    ctx.stroke();

    const avatarX = 117;
    const avatarY = 100;
    const radius = 55;

    const vipTier = profileData.vipTier || 0;
    
    // Profile border role mapping (easily replaceable by cosmetic purchases later)
    const borderMapping = {
      0: { color: '#00F0FF', width: 3, glow: 12 },
      1: { color: '#10B981', width: 3, glow: 12 }, // VIP -> Green Border
      2: { color: '#3B82F6', width: 3, glow: 12 }, // VIP+ -> Blue Border
      3: { color: '#8B5CF6', width: 3, glow: 12 }, // MVP -> Purple Border
      4: { color: '#F97316', width: 5, glow: 20 }, // Elite -> Orange Border
      5: { color: '#EAB308', width: 4, glow: 18 }  // Legend -> Gold Border
    };

    const borderConfig = borderMapping[vipTier] || borderMapping[0];
    const borderColor = borderConfig.color;
    const borderGlow = borderConfig.glow;
    const borderWidth = borderConfig.width;

    ctx.save();
    ctx.shadowColor = borderColor;
    ctx.shadowBlur = borderGlow;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, radius + borderWidth, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, radius, 0, Math.PI * 2);
    ctx.clip();
    try {
      const avatarUrl = typeof user.displayAvatarURL === 'function'
        ? user.displayAvatarURL({ extension: 'png', size: 256 })
        : (user.avatar || user.displayAvatarURL || 'https://cdn.discordapp.com/embed/avatars/0.png');
      const avatarImg = await loadImage(avatarUrl);
      ctx.drawImage(avatarImg, avatarX - radius, avatarY - radius, radius * 2, radius * 2);
    } catch {
      ctx.fillStyle = '#4F545C';
      ctx.fillRect(avatarX - radius, avatarY - radius, radius * 2, radius * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 40px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const initial = user.username ? user.username.charAt(0).toUpperCase() : '?';
      ctx.fillText(initial, avatarX, avatarY);
    }
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold 18px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const displayName = user.displayName || user.username;
    const truncatedDispName = displayName.length > 14 ? displayName.slice(0, 12) + '...' : displayName;
    ctx.fillText(truncatedDispName, avatarX, 175);

    ctx.fillStyle = '#8E9297';
    ctx.font = `13px ${fontStack}`;
    const truncatedUsername = user.username.length > 16 ? user.username.slice(0, 14) + '...' : user.username;
    ctx.fillText(`@${truncatedUsername}`, avatarX, 200);

    // Draw VIP Badges in left sidebar
    if (vipTier >= 1) {
      const badgeLabels = {
        1: '🟢 VIP',
        2: '🔵 VIP+',
        3: '🏆 MVP BADGE',
        4: '👑 ELITE BADGE',
        5: '🌟 LEGEND BADGE'
      };
      
      const badgeColors = {
        1: '#10B981',
        2: '#3B82F6',
        3: '#8B5CF6',
        4: '#F97316',
        5: '#EAB308'
      };

      const label = badgeLabels[vipTier];
      const color = badgeColors[vipTier];

      if (label && color) {
        // Draw pill badge
        ctx.font = `bold 11px ${fontStack}`;
        const textW = ctx.measureText(label).width;
        const pillW = textW + 16;
        const pillH = 22;
        const pillX = avatarX - pillW / 2;
        const pillY = 225;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 11);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, avatarX, pillY + pillH / 2);
      }
    }

    ctx.fillStyle = '#5A5D64';
    ctx.font = `bold 11px ${fontStack}`;
    const truncatedServerName = guild.name.length > 20 ? guild.name.slice(0, 18) + '...' : guild.name;
    ctx.fillText(truncatedServerName.toUpperCase(), avatarX, 335);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#00F0FF';
    ctx.font = `bold 14px ${fontStack}`;
    ctx.fillText('PROFILE STATUS', 260, 50);

    const drawStat = (label, value, x, y) => {
      ctx.fillStyle = '#8E9297';
      ctx.font = `13px ${fontStack}`;
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 18px ${fontStack}`;
      ctx.fillText(value, x, y + 22);
    };

    const currencyName = currencyService.getName(guild?.id);
    const vipStatusText = vipTier === 1 ? 'VIP' :
                          vipTier === 2 ? 'VIP+' :
                          vipTier === 3 ? 'MVP' :
                          vipTier === 4 ? 'Elite' :
                          vipTier === 5 ? 'Legend' : 'None';

    drawStat('💰 Wallet', `${profileData.wallet.toLocaleString()} ${currencyName}`, 260, 95);
    drawStat('🏦 Bank', `${profileData.bank.toLocaleString()} ${currencyName}`, 520, 95);
    drawStat('⭐ Level', `Level ${profileData.level}`, 260, 170);
    drawStat('✨ XP', `${profileData.xp.toLocaleString()} / ${profileData.requiredXp.toLocaleString()} XP`, 520, 170);
    drawStat('🏆 Server Rank', `#${profileData.rank}`, 260, 245);
    drawStat('👑 VIP Rank', vipStatusText, 520, 245);

    const barX = 260;
    const barY = 325;
    const barW = 485;
    const barH = 20;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 10);
    ctx.fill();

    const fillRatio = Math.min(Math.max(profileData.progress, 0), 1);
    const fillWidth = Math.max(20, barW * fillRatio);

    const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    barGrad.addColorStop(0, '#00F0FF');
    barGrad.addColorStop(1, '#9A00FF');
    ctx.fillStyle = barGrad;
    ctx.beginPath();
    ctx.roundRect(barX, barY, fillWidth, barH, 10);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold 11px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(fillRatio * 100)}% to next level`, barX + barW / 2, barY + barH / 2);

    const roundedCanvas = createCanvas(width, height);
    const rCtx = roundedCanvas.getContext('2d');
    rCtx.beginPath();
    rCtx.roundRect(0, 0, width, height, 16);
    rCtx.clip();
    rCtx.drawImage(canvas, 0, 0);

    return roundedCanvas.toBuffer('image/png');
  }
}

module.exports = new ImageService();
