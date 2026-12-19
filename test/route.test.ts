import { describe, expect, it } from 'vitest';
import { isValidRef, jobPageUrl, parseJobUrl, refKey } from '../src/core/route';

describe('parseJobUrl', () => {
  it.each([
    ['https://job-boards.greenhouse.io/anthropic/jobs/4461450008', { ats: 'greenhouse', board: 'anthropic', id: '4461450008' }],
    ['https://boards.greenhouse.io/figma/jobs/6280374004?gh_jid=6280374004', { ats: 'greenhouse', board: 'figma', id: '6280374004' }],
    ['https://job-boards.greenhouse.io/discord/jobs/8987422002#app', { ats: 'greenhouse', board: 'discord', id: '8987422002' }],
    [
      'https://job-boards.greenhouse.io/embed/job_app?for=airbnb&validityToken=abc%3D%3D&token=8485054',
      { ats: 'greenhouse', board: 'airbnb', id: '8485054' },
    ],
    ['https://jobs.lever.co/zoox/7dd45151-9d8a-45a4-bb33-86fb88c1995d', { ats: 'lever', board: 'zoox', id: '7dd45151-9d8a-45a4-bb33-86fb88c1995d' }],
    ['https://jobs.lever.co/zoox/7DD45151-9D8A-45A4-BB33-86FB88C1995D/apply', { ats: 'lever', board: 'zoox', id: '7dd45151-9d8a-45a4-bb33-86fb88c1995d' }],
    ['https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff', { ats: 'ashby', board: 'linear', id: 'd3bc1ced-3ce4-4086-a050-555055dbb1ff' }],
    ['https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff/application', { ats: 'ashby', board: 'linear', id: 'd3bc1ced-3ce4-4086-a050-555055dbb1ff' }],
  ])('%s', (url, ref) => {
    expect(parseJobUrl(url)).toEqual(ref);
  });

  it.each([
    'https://job-boards.greenhouse.io/anthropic',
    'https://job-boards.greenhouse.io/anthropic/jobs',
    'https://job-boards.greenhouse.io/anthropic/jobs/notanumber',
    'http://job-boards.greenhouse.io/anthropic/jobs/4461450008',
    'https://job-boards.greenhouse.io/embed/job_app?for=airbnb',
    'https://jobs.lever.co/zoox',
    'https://jobs.lever.co/zoox/not-a-uuid',
    'https://jobs.lever.co/zoox/7dd45151-9d8a-45a4-bb33-86fb88c1995d/something',
    'https://jobs.ashbyhq.com/linear',
    'https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff/apply-elsewhere',
    'https://evil.example/anthropic/jobs/4461450008',
    'https://job-boards.greenhouse.io.evil.example/anthropic/jobs/4461450008',
    'not a url',
  ])('rejects %s', (url) => {
    expect(parseJobUrl(url)).toBeNull();
  });
});

describe('refKey, jobPageUrl, isValidRef', () => {
  it('keys are case-insensitive on board and id', () => {
    expect(refKey({ ats: 'lever', board: 'Zoox', id: 'ABC' })).toBe(refKey({ ats: 'lever', board: 'zoox', id: 'abc' }));
  });

  it('round-trips through the public job page URL', () => {
    for (const url of [
      'https://job-boards.greenhouse.io/anthropic/jobs/4461450008',
      'https://jobs.lever.co/zoox/7dd45151-9d8a-45a4-bb33-86fb88c1995d',
      'https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff',
    ]) {
      expect(jobPageUrl(parseJobUrl(url)!)).toBe(url);
    }
  });

  it('validates refs arriving by message', () => {
    expect(isValidRef({ ats: 'greenhouse', board: 'anthropic', id: '4461450008' })).toBe(true);
    expect(isValidRef({ ats: 'greenhouse', board: '../x', id: '4461450008' })).toBe(false);
    expect(isValidRef({ ats: 'lever', board: 'zoox', id: '123' })).toBe(false);
    expect(isValidRef({ ats: 'workday', board: 'x', id: '1' })).toBe(false);
    expect(isValidRef(null)).toBe(false);
  });
});
