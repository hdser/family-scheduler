// A familiar title on its own can also be the name of a new event.
export function correctionTargets(text, events) {
  const correction = /\b(?:cancel(?:led|ed|lation)?|reschedul\w*|postpon\w*|mov(?:e|ed|ing)|correct(?:ion|ed)?|changed?|instead|no longer|now at|new (?:time|venue)|updated (?:time|venue))\b/iu.test(text);
  const meetTime = /\b(?:meet(?:ing)?(?: at| time)?|samling)\s*[:=]?\s*\d{1,2}:\d{2}\b/iu.exec(text);
  if (!correction && !meetTime) return [];
  // “Autumn Cup meet 08:15” is the abbreviated correction used on the board.
  const subject = (correction ? text : text.slice(0, meetTime.index)).trim();
  return events.filter(({ title }) => {
    if (!title?.trim()) return false;
    const literalTitle = title.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const end = correction ? '(?![\\p{L}\\p{N}])' : '[\\s,:–—-]*$';
    return new RegExp('(?:^|[^\\p{L}\\p{N}])' + literalTitle + end, 'iu').test(subject);
  });
}
