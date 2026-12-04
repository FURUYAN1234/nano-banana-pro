export function isMonologueCaptionRoute(route) {
  return typeof route === 'string' && /心内語|モノローグ|独白|内声|inner monologue/i.test(route)
    && /(?:尾|しっぽ|尻尾)(?:を)?(?:付けない|つけない|なし|無し)|(?:キャプション|矩形|四角(?:い)?枠)|\b(?:caption|tailless|no tail|without a tail)\b/i.test(route);
}
