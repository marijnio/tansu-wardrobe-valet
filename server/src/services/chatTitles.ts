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
 * focused garment names or linked product labels when the message is short or generic.
 */
export function deriveChatTitleFromMessage(
  message: string,
  maxLength = 48,
  focusedGarmentNames?: string[],
  linkedProductLabels?: string[],
  outfitTitle?: string
): string {
  const urlMatch = /https?:\/\/([^\s/<>?#]+)/i.exec(message);
  const hasUrl = Boolean(urlMatch);
  const strippedRaw = hasUrl
    ? message
        .replace(/https?:\/\/[^\s<>]+/gi, ' ')
        .replace(/\s+([,.;:!?])/g, '$1')
        .replace(/[:\-–—]+\s*$/, '')
    : message;

  const cleaned = capitalizeFirst(
    stripWrappingQuotes(collapseWhitespace(strippedRaw))
  );
  const names = (focusedGarmentNames ?? [])
    .map((name) => collapseWhitespace(name))
    .filter(Boolean);
  const productLabels = (linkedProductLabels ?? [])
    .map((label) => collapseWhitespace(label))
    .filter(Boolean);
  const cleanedOutfitTitle = outfitTitle ? collapseWhitespace(outfitTitle) : '';

  if (productLabels.length > 0) {
    const lowerMsg = cleaned.toLowerCase();
    const mentionsFirst = lowerMsg.includes(productLabels[0]!.toLowerCase());
    if (
      !mentionsFirst &&
      (!cleaned ||
        cleaned.length <= 64 ||
        /\b(this|these|it|them|link|one|check|thoughts|buy|worth|wear|pair)\b/i.test(
          cleaned
        ))
    ) {
      let linkedTitle: string;
      if (productLabels.length === 1 && names.length > 0) {
        linkedTitle = `${productLabels[0]!} + ${names[0]!}`;
      } else if (productLabels.length === 1) {
        linkedTitle = productLabels[0]!;
      } else if (productLabels.length === 2) {
        linkedTitle = `${productLabels[0]!} vs ${productLabels[1]!}`;
      } else {
        linkedTitle = `${productLabels[0]!} vs ${productLabels[1]!} + ${
          productLabels.length - 2
        } more`;
      }
      return truncateAtWordBoundary(linkedTitle, maxLength);
    }
  }

  if (cleanedOutfitTitle) {
    const lowerMsg = cleaned.toLowerCase();
    const mentionsOutfit = lowerMsg.includes(cleanedOutfitTitle.toLowerCase());
    if (
      !mentionsOutfit &&
      (!cleaned ||
        cleaned.length <= 72 ||
        /\b(this|these|outfit|look|warm|swap|pick|rain|wind|layer)\b/i.test(
          cleaned
        ))
    ) {
      return truncateAtWordBoundary(cleanedOutfitTitle, maxLength);
    }
  }

  if (names.length > 0) {
    const lowerMsg = cleaned.toLowerCase();
    const mentionsFirst = lowerMsg.includes(names[0]!.toLowerCase());
    if (
      !mentionsFirst &&
      (!cleaned ||
        cleaned.length <= 64 ||
        /\b(this|these|it|them)\b/i.test(cleaned))
    ) {
      const focusedTitle =
        names.length === 1
          ? `Styling ${names[0]!}`
          : names.length === 2
          ? `${names[0]!} + ${names[1]!}`
          : `${names[0]!}, ${names[1]!} + ${names.length - 2} more`;
      return truncateAtWordBoundary(focusedTitle, maxLength);
    }
  }

  if (!cleaned) {
    if (urlMatch?.[1]) {
      const host = urlMatch[1].replace(/^www\./i, '');
      return truncateAtWordBoundary(`Product from ${host}`, maxLength);
    }
    return 'New conversation';
  }
  return truncateAtWordBoundary(cleaned, maxLength);
}

/**
 * Sanitizes an LLM-generated session title, falling back to a message-derived title
 * if the generated value is empty or generic.
 */
export function sanitizeSessionTitle(
  raw: string | undefined,
  fallbackMessage: string,
  focusedGarmentNames?: string[],
  linkedProductLabels?: string[],
  outfitTitle?: string
): string {
  if (!raw) {
    return deriveChatTitleFromMessage(
      fallbackMessage,
      48,
      focusedGarmentNames,
      linkedProductLabels,
      outfitTitle
    );
  }
  const cleaned = stripWrappingQuotes(collapseWhitespace(raw))
    .replace(/\.+$/, '')
    .trim();
  if (!cleaned || isGenericConsultTitle(cleaned)) {
    return deriveChatTitleFromMessage(
      fallbackMessage,
      48,
      focusedGarmentNames,
      linkedProductLabels,
      outfitTitle
    );
  }
  return truncateAtWordBoundary(cleaned, 60);
}
