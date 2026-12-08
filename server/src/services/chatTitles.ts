function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function stripWrappingQuotes(text: string): string {
  return text.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
}

function capitalizeFirst(text: string): string {
  if (!text) return text;
  const first = text.charAt(0);
  if (first >= 'a' && first <= 'z') {
    return first.toUpperCase() + text.slice(1);
  }
  return text;
}

function truncateAtWordBoundary(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const sliced = text.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace >= 20 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.trimEnd()}…`;
}

/**
 * Returns true if a chat session title is a generic placeholder rather than a meaningful topic.
 */
export function isGenericConsultTitle(title: string): boolean {
  const normalized = collapseWhitespace(title).toLowerCase();
  return (
    normalized === 'wardrobe consult' ||
    normalized === 'new chat' ||
    normalized === 'new conversation' ||
    normalized.endsWith(' consult')
  );
}

/**
 * Derives a clean, readable session title from a user message, incorporating
 * focused garment names when the message is short or generic.
 */
export function deriveChatTitleFromMessage(
  message: string,
  maxLength = 48,
  focusedGarmentNames?: string[]
): string {
  const cleaned = capitalizeFirst(
    stripWrappingQuotes(collapseWhitespace(message))
  );
  const names = (focusedGarmentNames ?? [])
    .map((name) => collapseWhitespace(name))
    .filter(Boolean);

  if (names.length > 0) {
    const lowerMsg = cleaned.toLowerCase();
    const mentionsFirst = lowerMsg.includes(names[0]!.toLowerCase());
    if (!mentionsFirst && (!cleaned || cleaned.length <= 64 || /\b(this|these|it|them)\b/i.test(cleaned))) {
      const focusedTitle =
        names.length === 1
          ? `Styling ${names[0]!}`
          : names.length === 2
          ? `${names[0]!} + ${names[1]!}`
          : `${names[0]!}, ${names[1]!} + ${names.length - 2} more`;
      return truncateAtWordBoundary(focusedTitle, maxLength);
    }
  }

  if (!cleaned) return 'New conversation';
  return truncateAtWordBoundary(cleaned, maxLength);
}

/**
 * Sanitizes an LLM-generated session title, falling back to a message-derived title
 * if the generated value is empty or generic.
 */
export function sanitizeSessionTitle(
  raw: string | undefined,
  fallbackMessage: string,
  focusedGarmentNames?: string[]
): string {
  if (!raw) {
    return deriveChatTitleFromMessage(fallbackMessage, 48, focusedGarmentNames);
  }
  const cleaned = stripWrappingQuotes(collapseWhitespace(raw))
    .replace(/\.+$/, '')
    .trim();
  if (!cleaned || isGenericConsultTitle(cleaned)) {
    return deriveChatTitleFromMessage(fallbackMessage, 48, focusedGarmentNames);
  }
  return truncateAtWordBoundary(cleaned, 60);
}
