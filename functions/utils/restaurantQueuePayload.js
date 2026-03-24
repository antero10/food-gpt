/** Shared fields for Pub/Sub restaurant jobs (search + reservation). */

export function deriveSearchTerm(job) {
  const cuisine = String(job.cuisine || '').trim();
  const hint = String(job.restaurantHint || '').trim();
  if (hint && cuisine) return `${cuisine} ${hint}`;
  if (hint) return hint;
  if (cuisine) return `${cuisine} restaurants`;
  return 'restaurants';
}

export function deriveAddressString(job) {
  return String(job.address_string || job.location || '').trim();
}
