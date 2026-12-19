import { describe, expect, it } from 'vitest';
import { boardGuessesFromHost, detectJob, type PageSnapshot } from '../src/core/detect';

function snap(url: string, extra: Partial<PageSnapshot> = {}): PageSnapshot {
  return { url, iframeSrcs: [], scriptSrcs: [], linkHrefs: [], ...extra };
}

// The iframe and script URLs below are what careers.airbnb.com and
// databricks.com actually contained on 2026-12-19 (validity tokens shortened).
describe('detectJob', () => {
  it('uses the page URL on a hosted job board', () => {
    expect(detectJob(snap('https://jobs.lever.co/zoox/7dd45151-9d8a-45a4-bb33-86fb88c1995d'))).toEqual({
      kind: 'found',
      via: 'url',
      ref: { ats: 'lever', board: 'zoox', id: '7dd45151-9d8a-45a4-bb33-86fb88c1995d' },
    });
  });

  it('reads an embedded Greenhouse application iframe (careers.airbnb.com)', () => {
    const d = detectJob(
      snap('https://careers.airbnb.com/positions/8485054/?gh_jid=8485054', {
        iframeSrcs: ['https://job-boards.greenhouse.io/embed/job_app?for=airbnb&validityToken=Et0L2&token=8485054'],
        scriptSrcs: ['https://boards.greenhouse.io/embed/job_board/js?for=airbnb'],
      }),
    );
    expect(d).toEqual({ kind: 'found', via: 'iframe', ref: { ats: 'greenhouse', board: 'airbnb', id: '8485054' } });
  });

  it('pairs gh_jid with the board from the embed script when the iframe has not loaded', () => {
    const d = detectJob(
      snap('https://www.databricks.com/company/careers/x/-8805655002?gh_jid=8805655002', {
        scriptSrcs: ['https://boards.greenhouse.io/embed/job_board/js?for=databricks'],
      }),
    );
    expect(d).toEqual({ kind: 'found', via: 'iframe', ref: { ats: 'greenhouse', board: 'databricks', id: '8805655002' } });
  });

  it('falls back to hostname guesses for gh_jid with no embed (stripe.com renders its own page)', () => {
    expect(detectJob(snap('https://stripe.com/careers/search?gh_jid=8138044'))).toEqual({ kind: 'greenhouse-id', id: '8138044', boards: ['stripe'] });
  });

  it('ignores a malformed gh_jid', () => {
    expect(detectJob(snap('https://stripe.com/jobs?gh_jid=abc'))).toEqual({ kind: 'none' });
  });

  it('pairs ashby_jid with the org from an Ashby embed script', () => {
    const d = detectJob(
      snap('https://example.com/careers?ashby_jid=D3BC1CED-3CE4-4086-A050-555055DBB1FF', {
        scriptSrcs: ['https://jobs.ashbyhq.com/linear/embed?version=2'],
      }),
    );
    expect(d).toEqual({ kind: 'found', via: 'iframe', ref: { ats: 'ashby', board: 'linear', id: 'd3bc1ced-3ce4-4086-a050-555055dbb1ff' } });
  });

  it('uses the only job link on a page, and refuses to pick between several', () => {
    const one = 'https://jobs.lever.co/zoox/7dd45151-9d8a-45a4-bb33-86fb88c1995d';
    expect(detectJob(snap('https://example.com/careers/motion', { linkHrefs: [one, `${one}/apply`, 'https://example.com/'] }))).toMatchObject({
      kind: 'found',
      via: 'link',
    });
    expect(
      detectJob(
        snap('https://example.com/careers', {
          linkHrefs: [one, 'https://job-boards.greenhouse.io/anthropic/jobs/4461450008'],
        }),
      ),
    ).toEqual({ kind: 'ambiguous', count: 2 });
  });

  it('finds nothing on an unrelated page', () => {
    expect(detectJob(snap('https://example.com/', { linkHrefs: ['https://jobs.lever.co/zoox'] }))).toEqual({ kind: 'none' });
    expect(detectJob(snap('not a url'))).toEqual({ kind: 'none' });
  });
});

describe('boardGuessesFromHost', () => {
  it.each([
    ['stripe.com', ['stripe']],
    ['careers.airbnb.com', ['airbnb']],
    ['www.databricks.com', ['databricks']],
    ['jobs.example.co.uk', ['example']],
    ['figma.careers.example.com', ['example', 'figma']],
    ['localhost', []],
  ])('%s', (host, guesses) => {
    expect(boardGuessesFromHost(host)).toEqual(guesses);
  });
});
