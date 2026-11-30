import React from 'react';

/**
 * EmojiRenderer Component
 * Parses custom Discord emojis (both static & animated) and standard unicode emojis.
 * Static custom emojis format: <:name:id>
 * Animated custom emojis format: <a:name:id>
 * Converts them to Discord CDN images.
 */
export default function EmojiRenderer({ text, className = "w-5 h-5 inline-block align-text-bottom mx-0.5" }) {
  if (typeof text !== 'string') {
    return <span>{text}</span>;
  }

  // Regex to detect <:name:id> or <a:name:id>
  const customEmojiRegex = /<(a?):([a-zA-Z0-9_~]+):([0-9]+)>/g;
  
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = customEmojiRegex.exec(text)) !== null) {
    const matchIndex = match.index;
    
    // Append preceding plain text
    if (matchIndex > lastIndex) {
      parts.push(text.substring(lastIndex, matchIndex));
    }

    const isAnimated = match[1] === 'a';
    const emojiName = match[2];
    const emojiId = match[3];
    const ext = isAnimated ? 'gif' : 'png';
    const emojiUrl = `https://cdn.discordapp.com/emojis/${emojiId}.${ext}?size=48`;

    parts.push(
      <img
        key={`${emojiId}-${matchIndex}`}
        src={emojiUrl}
        alt={emojiName}
        title={`:${emojiName}:`}
        className={className}
        onError={(e) => {
          // If the image fails to fetch (e.g. invalid ID or deleted), replace with raw string fallback
          e.target.style.display = 'none';
          const fallbackSpan = document.createElement('span');
          fallbackSpan.innerText = `<${isAnimated ? 'a' : ''}:${emojiName}:${emojiId}>`;
          e.target.parentNode.insertBefore(fallbackSpan, e.target);
        }}
      />
    );

    lastIndex = customEmojiRegex.lastIndex;
  }

  // Append remaining trailing text
  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex));
  }

  if (parts.length === 0) {
    return <span>{text}</span>;
  }

  return (
    <span className="inline-flex items-center gap-0.5 font-medium">
      {parts.map((p, idx) => (
        <React.Fragment key={idx}>{p}</React.Fragment>
      ))}
    </span>
  );
}
