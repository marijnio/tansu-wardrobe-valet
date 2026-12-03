import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectBotBlock,
  extractProductFromHtml,
  isPrivateOrReservedIp,
  ProductScrapeError,
  validatePublicHttpUrl,
} from '../productScraper.js';

test('isPrivateOrReservedIp blocks loopback, LAN, link-local, and ULA ranges', () => {
  const blocked = [
    '127.0.0.1',
    '127.10.20.30',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:192.168.1.10',
  ];

  for (const ip of blocked) {
    assert.equal(
      isPrivateOrReservedIp(ip),
      true,
      `Expected ${ip} to be flagged as private/reserved`
    );
  }

  const allowed = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(
      isPrivateOrReservedIp(ip),
      false,
      `Expected ${ip} to be allowed`
    );
  }
});

test('validatePublicHttpUrl blocks non-http schemes, localhost, credentials, and private IPs', async () => {
  const badUrls = [
    'file:///etc/passwd',
    'ftp://example.com/item',
    'http://localhost:3000/api/garments',
    'http://127.0.0.1:8080/test',
    'http://192.168.1.50/admin',
    'http://169.254.169.254/latest/meta-data/',
    'https://user:pass@example.com/product',
    'not-a-url',
  ];

  for (const bad of badUrls) {
    await assert.rejects(
      () => validatePublicHttpUrl(bad),
      (err: unknown) => err instanceof ProductScrapeError && err.code === 'INVALID_URL'
    );
  }

  const ok = await validatePublicHttpUrl('https://1.1.1.1/products/chore-coat');
  assert.equal(ok.hostname, '1.1.1.1');
});

test('extractProductFromHtml parses JSON-LD ProductGroup variants, prioritizes color matches, and filters non-product images', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <title>Canvas Chore Coat | Atelier</title>
        <meta property="og:image" content="https://cdn.example.com/og-default.jpg" />
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "ProductGroup",
            "name": "Duck Canvas Chore Coat",
            "brand": { "@type": "Brand", "name": "Atelier Workwear" },
            "material": "12oz Organic Cotton Duck Canvas",
            "description": "<p>Boxy cropped work jacket with corozo buttons and three patch pockets.</p>",
            "hasVariant": [
              {
                "@type": "Product",
                "color": "Navy",
                "image": "https://cdn.example.com/chore-navy.jpg"
              },
              {
                "@type": "Product",
                "color": "Olive Moss",
                "image": "//cdn.example.com/chore-olive.jpg"
              }
            ]
          }
        </script>
      </head>
      <body>
        <nav>Home Shop About</nav>
        <main>
          <h1>Duck Canvas Chore Coat</h1>
          <p>Relaxed boxy fit. Two lower patch pockets, chest pocket, unlined.</p>
          <img src="/assets/logo.png" alt="Brand logo" />
          <img src="/assets/pixel.png" width="1" height="1" alt="" />
          <img src="/images/chore-detail.webp" alt="Chore coat pocket stitching" />
          <img src="data:image/png;base64,AAAA" alt="Inline" />
        </main>
        <footer>Copyright Atelier</footer>
      </body>
    </html>
  `;

  const parsed = extractProductFromHtml(
    html,
    'https://store.example.com/products/chore-coat',
    'Olive'
  );

  assert.equal(parsed.title, 'Duck Canvas Chore Coat');
  assert.equal(parsed.brand, 'Atelier Workwear');
  assert.equal(parsed.material, '12oz Organic Cotton Duck Canvas');
  assert.match(parsed.description ?? '', /Boxy cropped work jacket/);
  assert.deepEqual(parsed.colors, ['Navy', 'Olive Moss']);

  // Olive variant image must rank first due to colorHint="Olive"
  assert.equal(
    parsed.candidateImages[0]?.url,
    'https://cdn.example.com/chore-olive.jpg'
  );
  // Relative gallery image must resolve and logo/pixel/data URI must be excluded
  const urls = parsed.candidateImages.map((c) => c.url);
  assert.ok(urls.includes('https://store.example.com/images/chore-detail.webp'));
  assert.ok(!urls.some((u) => u.includes('logo.png')));
  assert.ok(!urls.some((u) => u.includes('pixel.png')));
  assert.ok(!urls.some((u) => u.startsWith('data:')));

  // Cleaned text strips nav/footer
  assert.ok(parsed.cleanedText.includes('Two lower patch pockets'));
  assert.ok(!parsed.cleanedText.includes('Copyright Atelier'));
});

test('detectBotBlock identifies Cloudflare/Akamai blocks vs normal product HTML', () => {
  assert.equal(
    detectBotBlock(
      403,
      '<html><title>Just a moment...</title><div id="cf-browser-verification"></div></html>',
      40
    ),
    true
  );
  assert.equal(
    detectBotBlock(
      200,
      '<html><title>Attention Required! | Cloudflare</title><body>Enable JavaScript and cookies to continue</body></html>',
      45
    ),
    true
  );
  assert.equal(
    detectBotBlock(
      200,
      '<html><body><h1>Merino Crewneck</h1><p>Soft 100% extrafine merino knit sweater with ribbed collar and cuffs for everyday layering.</p></body></html>',
      140
    ),
    false
  );
});
