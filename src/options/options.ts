import type { Request, Result } from '../core/messages';
import { FEATURES_KEY, normalizeFeatures, type Features } from '../core/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function say(el: HTMLElement, text: string, kind: 'ok' | 'err' | '' = ''): void {
  el.textContent = text;
  el.className = `status ${kind}`.trim();
}

function send<T>(msg: Request): Promise<Result<T>> {
  return chrome.runtime.sendMessage(msg) as Promise<Result<T>>;
}

async function init(): Promise<void> {
  $('version').textContent = chrome.runtime.getManifest().version;
  const features = normalizeFeatures((await chrome.storage.local.get(FEATURES_KEY))[FEATURES_KEY]);
  document.querySelectorAll<HTMLInputElement>('input[data-feature]').forEach((box) => {
    const name = box.dataset.feature as keyof Features;
    box.checked = features[name];
    box.addEventListener('change', async () => {
      const current = normalizeFeatures((await chrome.storage.local.get(FEATURES_KEY))[FEATURES_KEY]);
      current[name] = box.checked;
      await chrome.storage.local.set({ [FEATURES_KEY]: current });
      say($('features-status'), 'Saved. Open job pages update right away.', 'ok');
    });
  });
}

$('clear-cache').addEventListener('click', async () => {
  const res = await send<number>({ type: 'clear-cache' });
  say($('cache-status'), res.ok ? `Cleared ${res.data} cached item${res.data === 1 ? '' : 's'}.` : 'Could not clear the cache.', res.ok ? 'ok' : 'err');
});

void init();
