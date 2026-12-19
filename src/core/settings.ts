/** User settings, stored in chrome.storage.local under FEATURES_KEY. */

export interface Features {
  /** Show the panel automatically on Greenhouse, Lever and Ashby job pages. Off: only when the toolbar button is clicked. */
  autoShow: boolean;
  /** "Last updated" row and the refreshed note (Greenhouse only). */
  updated: boolean;
  /** Other open postings with the same or near-same title. */
  duplicates: boolean;
  /** Open roles at the company and how many are 90+ days old. */
  company: boolean;
  /** Pay range from the API or the description. */
  pay: boolean;
}

export const DEFAULT_FEATURES: Features = {
  autoShow: true,
  updated: true,
  duplicates: true,
  company: true,
  pay: true,
};

export const FEATURES_KEY = 'features';

export function normalizeFeatures(raw: unknown): Features {
  const out = { ...DEFAULT_FEATURES };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(DEFAULT_FEATURES) as Array<keyof Features>) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}
