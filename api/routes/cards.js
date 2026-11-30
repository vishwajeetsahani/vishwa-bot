/**
 * api/routes/cards.js
 * -----------------------------------------------------------------------
 * Cards REST API Route (Vishwa Bot v2.0)
 * Provides true WYSIWYG image card previews by running the identical
 * ImageService canvas renderer used for Discord welcome/goodbye cards.
 * -----------------------------------------------------------------------
 */

const express = require('express');
const container = require('../../utils/container');
const imageServiceFallback = require('../../utils/imageService');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

function getImageService() {
  return container.has('image') ? container.resolve('image') : imageServiceFallback;
}

/**
 * POST /api/v1/cards/preview
 */
router.post('/preview', authenticateToken, async (req, res) => {
  try {
    const {
      guildId,
      cardType = 'WELCOME',
      username = 'SampleUser',
      avatar = 'https://cdn.discordapp.com/embed/avatars/0.png',
      memberCount = 100,
      serverName = 'Sample Server',
      theme = 'minimal',
      bgType = 'theme',
      bgValue = 'discord',
      bgBlur,
      overlayOpacity,
      subtitle,
      customText,
      mode = 'dark',

      // Avatar settings
      avatarPosition,
      avatarSize,
      avatarBorderWidth,
      avatarBorderColor,
      avatarShadow,

      // Typography settings
      usernameFontSize,
      usernameFontWeight,
      usernameColor,
      usernameGlow,
      subtitleFont,
      subtitleSize,
      subtitleColor,

      // Badge settings
      badgeStyle,
      badgeShape,
      badgeColor,

      // Card container settings
      borderRadius,
      padding,
      cardShadow,
      transparency,

      // Accent colors
      primaryColor,
      secondaryColor,

      // Nested cardConfig fallback
      cardConfig
    } = req.body || {};

    const resolvedCardType = (cardType || 'WELCOME').toUpperCase();
    const defaultSubtitle = resolvedCardType === 'GOODBYE'
      ? 'Hope to see you again!'
      : 'Welcome to the server!';

    const options = {
      cardType: resolvedCardType,
      theme: theme || cardConfig?.theme || 'minimal',
      bgType: bgType || cardConfig?.bgType || 'theme',
      bgValue: bgValue || cardConfig?.bgValue || 'discord',
      bgBlur: bgBlur ?? cardConfig?.bgBlur ?? 0,
      overlayOpacity: overlayOpacity ?? cardConfig?.overlayOpacity ?? 0.45,
      customText: subtitle || customText || cardConfig?.customText || defaultSubtitle,
      subtitle: subtitle || customText || cardConfig?.subtitle || defaultSubtitle,
      mode: mode || cardConfig?.mode || 'dark',

      avatarPosition: avatarPosition || cardConfig?.avatarPosition || 'left',
      avatarSize: avatarSize ?? cardConfig?.avatarSize ?? 65,
      avatarBorderWidth: avatarBorderWidth ?? cardConfig?.avatarBorderWidth ?? 4,
      avatarBorderColor: avatarBorderColor || cardConfig?.avatarBorderColor,
      avatarShadow: avatarShadow ?? cardConfig?.avatarShadow ?? true,

      usernameFontSize: usernameFontSize ?? cardConfig?.usernameFontSize ?? 32,
      usernameFontWeight: usernameFontWeight || cardConfig?.usernameFontWeight || 'bold',
      usernameColor: usernameColor || cardConfig?.usernameColor,
      usernameGlow: usernameGlow ?? cardConfig?.usernameGlow ?? false,
      subtitleFont: subtitleFont || cardConfig?.subtitleFont || 'sans-serif',
      subtitleSize: subtitleSize ?? cardConfig?.subtitleSize ?? 18,
      subtitleColor: subtitleColor || cardConfig?.subtitleColor,

      badgeStyle: badgeStyle || cardConfig?.badgeStyle || 'pill',
      badgeShape: badgeShape || cardConfig?.badgeShape || 'rounded',
      badgeColor: badgeColor || cardConfig?.badgeColor,

      borderRadius: borderRadius ?? cardConfig?.borderRadius ?? 16,
      padding: padding ?? cardConfig?.padding ?? 20,
      cardShadow: cardShadow ?? cardConfig?.cardShadow ?? true,
      transparency: transparency ?? cardConfig?.transparency,

      primaryColor: primaryColor || cardConfig?.primaryColor,
      secondaryColor: secondaryColor || cardConfig?.secondaryColor
    };

    const mockUser = {
      username: username || 'SampleUser',
      avatar: avatar || 'https://cdn.discordapp.com/embed/avatars/0.png',
      displayAvatarURL: function () {
        return this.avatar;
      }
    };

    const mockGuild = {
      id: guildId || '0',
      name: serverName || 'Sample Server',
      memberCount: memberCount !== undefined ? Number(memberCount) : 100
    };

    const imageService = getImageService();

    let buffer;
    if (resolvedCardType === 'GOODBYE') {
      buffer = await imageService.generateGoodbyeCard(mockUser, mockGuild, options);
    } else {
      buffer = await imageService.generateWelcomeCard(mockUser, mockGuild, options);
    }

    if (req.headers.accept && req.headers.accept.includes('image/png')) {
      res.setHeader('Content-Type', 'image/png');
      return res.send(buffer);
    }

    const base64Image = `data:image/png;base64,${buffer.toString('base64')}`;
    return res.json({
      success: true,
      cardType: resolvedCardType,
      image: base64Image
    });
  } catch (err) {
    console.error('[API cards preview error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
