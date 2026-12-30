import { afterEach, describe, expect, it, vi } from 'vitest';
import { descriptionToText } from './description-to-text';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('descriptionToText', () => {
  it.each(['<br>', '<br/>', '<br />', '<BR>', '<Br >', '<br class="x">', '</br>'])(
    'turns %s into a line break',
    (lineBreak) => {
      expect(descriptionToText(`Uma linha${lineBreak}outra linha`)).toBe('Uma linha\noutra linha');
    },
  );

  it('counts the newline after a break only once', () => {
    expect(descriptionToText('Uma linha<br>\r\noutra linha')).toBe('Uma linha\noutra linha');
    expect(descriptionToText('Sinopse.<br><br>\n(Fonte: inventada)')).toBe(
      'Sinopse.\n\n(Fonte: inventada)',
    );
  });

  it('collapses blank lines to one and trims the ends', () => {
    expect(descriptionToText('<br><br>Um<br><br><br> \u00a0 <br><br>Dois<br><br>')).toBe(
      'Um\n\nDois',
    );
  });

  it('starts and ends a line on block elements', () => {
    expect(descriptionToText('<p>a</p><p>b</p>')).toBe('a\nb');
    expect(descriptionToText('<div>a</div><div>b</div>')).toBe('a\nb');
    expect(descriptionToText('<ul><li>a</li><li>b</li></ul>')).toBe('a\nb');
    expect(descriptionToText('a<p>b</p>c')).toBe('a\nb\nc');
  });

  it('keeps at most one blank line between paragraphs', () => {
    expect(descriptionToText('<p>a</p>\n\n<p>b</p>')).toBe('a\n\nb');
  });

  it('does not pile up lines for nested or empty blocks', () => {
    expect(descriptionToText('<div><p>a</p><p></p></div>')).toBe('a');
    expect(descriptionToText('<p>a</p><p></p><p>b</p>')).toBe('a\nb');
    expect(descriptionToText('<div>a<div>b</div>c</div>')).toBe('a\nb\nc');
    expect(descriptionToText('<p> </p><div></div><li></li>')).toBeNull();
  });

  it('does not count spaces around blocks as a line', () => {
    expect(descriptionToText('<p>a</p> <p>b</p>')).toBe('a\nb');
    expect(descriptionToText('<p>a</p><p> \u00a0 </p><p>b</p>')).toBe('a\nb');
    expect(descriptionToText('<p>a</p> \n\n <p>b</p>')).toBe('a\n\nb');
    expect(descriptionToText('a <p>b</p> c')).toBe('a\nb\nc');
  });

  it('does not add a blank line for a break at the end of a paragraph', () => {
    expect(descriptionToText('<p>a<br></p>')).toBe('a');
    expect(descriptionToText('<p>a<br>b</p>')).toBe('a\nb');
  });

  it('removes the other tags and keeps their text', () => {
    expect(descriptionToText('<p>A <b>Valkíria</b> <i>de <u>Ferro</u></i></p>')).toBe(
      'A Valkíria de Ferro',
    );
  });

  it('decodes entities once', () => {
    expect(descriptionToText('Mar &amp; Cobre &mdash; &#233; &#x2665;')).toBe(
      'Mar & Cobre \u2014 é \u2665',
    );
    expect(descriptionToText('&lt;b&gt;forte&lt;/b&gt;')).toBe('<b>forte</b>');
    expect(descriptionToText('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
  });

  it.each([null, '', '   ', '<br><br>', '<p> </p>', '&nbsp;', '<script>alert(1)</script>'])(
    'gives null for %j',
    (html) => {
      expect(descriptionToText(html)).toBeNull();
    },
  );

  it('drops the content of script and style, in HTML and in SVG', () => {
    expect(
      descriptionToText(
        '<style>p { color: red }</style>Antes <script>alert("x")</script>' +
          '<svg><script>alert(2)</script><style>a{}</style></svg>depois',
      ),
    ).toBe('Antes depois');
  });

  it('runs nothing and requests nothing from hostile markup', () => {
    const alert = vi.fn();
    const fetch = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.stubGlobal('fetch', fetch);

    const text = descriptionToText(
      '<img src="https://example.invalid/x.png" onerror="alert(1)">' +
        '<a href="javascript:alert(2)" onclick="alert(3)">clique</a>' +
        '<iframe src="https://example.invalid/"></iframe>' +
        '<meta http-equiv="refresh" content="0;url=https://example.invalid/">' +
        '<svg onload="alert(4)"></svg>',
    );

    expect(text).toBe('clique');
    expect(alert).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    // Nothing of the source was attached to the live page.
    expect(document.body.innerHTML).toBe('');
  });

  it('survives unclosed and broken tags', () => {
    expect(descriptionToText('<b><i>Aberto<br>sem fim')).toBe('Aberto\nsem fim');
    expect(descriptionToText('Antes <script>alert(1)')).toBe('Antes');
    expect(descriptionToText('Antes <img onerror="alert(1)"')).toBe('Antes');
    expect(descriptionToText('2 < 3 e 4 > 1')).toBe('2 < 3 e 4 > 1');
  });

  it('survives deeply nested and very long text', () => {
    expect(descriptionToText(`${'<span>'.repeat(5000)}fundo`)).toBe('fundo');

    const long = 'Neblina '.repeat(50_000);
    expect(descriptionToText(long)).toBe(long.trim());
    expect(descriptionToText(`a${'<br>'.repeat(20_000)}b`)).toBe('a\n\nb');
  });
});
