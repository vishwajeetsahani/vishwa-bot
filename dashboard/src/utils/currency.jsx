import React from 'react';
import EmojiRenderer from '../components/EmojiRenderer';

/**
 * Formats currency amount dynamically using React components.
 * E.g., returns: <span>500 <EmojiRenderer text="<:Vy_coin:1529342639349170236>" /> Vy Coin</span>
 */
export function formatCurrency(amount, settings) {
  const symbol = settings?.currencySymbol || '🪙';
  const name = settings?.currencyName || 'Coins';
  const val = typeof amount === 'number' ? amount.toLocaleString() : '0';
  return (
    <span className="inline-flex items-center gap-1.5 font-medium">
      <span>{val}</span>
      <EmojiRenderer text={symbol} />
      <span>{name}</span>
    </span>
  );
}

/**
 * Formats currency amount dynamically as a raw text string.
 */
export function formatCurrencyText(amount, settings) {
  const symbol = settings?.currencySymbol || '🪙';
  const name = settings?.currencyName || 'Coins';
  const val = typeof amount === 'number' ? amount.toLocaleString() : '0';
  return `${val} ${symbol} ${name}`;
}
