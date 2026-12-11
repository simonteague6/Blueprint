/** A stored URL without a scheme opens with https; the stored value is never rewritten. */
export function linkHref(url: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

export function domainOf(url: string): string {
  try {
    return new URL(linkHref(url)).hostname;
  } catch {
    return url;
  }
}
