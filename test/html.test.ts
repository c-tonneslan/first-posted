import { describe, expect, it } from 'vitest';
import { greenhouse, type GhJobDetail } from '../src/core/ats';
import { decodeEntities, htmlToText } from '../src/core/html';
import { body, loadFixture } from './helpers';

describe('htmlToText', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeEntities('&amp; &lt;b&gt; &#36;150 &#x2014; &mdash; &nbsp;x &bogus;')).toBe('& <b> $150 — —  x &bogus;');
  });

  it('turns block tags into line breaks and drops the rest', () => {
    expect(htmlToText('<div><p>Salary:</p><span>$1</span><span>–</span><span>$2</span></div><script>x()</script>')).toBe('Salary:\n$1–$2');
  });

  it("handles Greenhouse's entity-encoded content", () => {
    const fx = loadFixture('greenhouse__anthropic');
    const job = body<GhJobDetail>(fx, greenhouse.jobUrl('anthropic', '4461450008'));
    expect(job.content!.startsWith('&lt;')).toBe(true);
    const text = htmlToText(job.content!);
    expect(text).not.toMatch(/<[a-z]|&lt;|&amp;/i);
    expect(text).toContain('$222,800');
    expect(text).toContain('$290,000 USD');
  });
});
