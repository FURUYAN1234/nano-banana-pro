// Leave room for provider-side image normalization. Count the actual base64
// inputs, including data URL prefixes, before starting any paid comparison.
export function planSavedReview({ current, previous, references, gemini }, limit = 44_000_000) {
  if (gemini) return [{ previous, references }];
  const base = current.length;
  const batches = [{ previous, references: [] }];
  let used = base + (previous?.length ?? 0);
  const tooLarge = () => Object.assign(new Error(
    '保存ページと比較画像の組み合わせが送信上限を超えます。原稿は変更していません。'
  ), { code: 'BOOK_REVIEW_IMAGE_LIMIT' });
  if (used > limit) throw tooLarge();
  for (const ref of references) {
    const size = ref.dataUrl.length;
    if (base + size > limit) throw tooLarge();
    if (used + size > limit) {
      batches.push({ previous: null, references: [] });
      used = base;
    }
    batches.at(-1).references.push(ref);
    used += size;
  }
  return batches;
}

export function combineSavedReviews(reviews) {
  if (!reviews.length) throw new Error('No saved-page comparisons completed.');
  if (reviews.length === 1) return reviews[0];
  const findings = reviews.flatMap(review => review.findings);
  const status = reviews.some(review => review.status === 'defect') ? 'defect'
    : reviews.every(review => review.status === 'pass') ? 'pass' : 'unverified';
  return { status, findings, comparisons: reviews };
}
