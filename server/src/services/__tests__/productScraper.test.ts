import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {
  detectBotBlock,
  extractProductFromHtml,
  isPrivateOrReservedIp,
  pickBestSrcsetUrl,
  processCandidatePreview,
  ProductScrapeError,
  scrapeProductPage,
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

test('extractProductFromHtml extracts price from JSON-LD offers, AggregateOffer, and meta price tags', () => {
  const offerHtml = `
    <html>
      <head>
        <script type="application/ld+json">
          {
            "@type": "Product",
            "name": "Wool Trouser",
            "offers": { "@type": "Offer", "price": "185.50", "priceCurrency": "EUR" }
          }
        </script>
      </head>
      <body><h1>Wool Trouser</h1></body>
    </html>
  `;
  assert.equal(
    extractProductFromHtml(offerHtml, 'https://example.com/p/1').price,
    185.5
  );

  const aggHtml = `
    <html>
      <head>
        <script type="application/ld+json">
          {
            "@type": "Product",
            "name": "Canvas Parka",
            "offers": [{ "@type": "AggregateOffer", "lowPrice": "249,00" }]
          }
        </script>
      </head>
      <body><h1>Canvas Parka</h1></body>
    </html>
  `;
  assert.equal(
    extractProductFromHtml(aggHtml, 'https://example.com/p/2').price,
    249
  );

  const metaHtml = `
    <html>
      <head>
        <meta property="product:price:amount" content="€95.00" />
      </head>
      <body><h1>Oxford Shirt</h1></body>
    </html>
  `;
  assert.equal(
    extractProductFromHtml(metaHtml, 'https://example.com/p/3').price,
    95
  );

  const invalidHtml = `
    <html>
      <head>
        <meta property="product:price:amount" content="Call for pricing" />
      </head>
      <body><h1>Bespoke Coat</h1></body>
    </html>
  `;
  assert.equal(
    extractProductFromHtml(invalidHtml, 'https://example.com/p/4').price,
    null
  );
});

test('pickBestSrcsetUrl avoids oversized zoom masters while keeping target resolution', () => {
  assert.equal(
    pickBestSrcsetUrl(
      'https://cdn.example.com/400.jpg 400w, https://cdn.example.com/800.jpg 800w, https://cdn.example.com/1600.jpg 1600w, https://cdn.example.com/3200.jpg 3200w, https://cdn.example.com/4800.jpg 4800w'
    ),
    'https://cdn.example.com/1600.jpg'
  );

  assert.equal(
    pickBestSrcsetUrl(
      'https://cdn.example.com/600.jpg 600w, https://cdn.example.com/1200.jpg 1200w, https://cdn.example.com/1800.jpg 1800w, https://cdn.example.com/3600.jpg 3600w'
    ),
    'https://cdn.example.com/1800.jpg'
  );

  assert.equal(
    pickBestSrcsetUrl(
      'https://cdn.example.com/400.jpg 400w, https://cdn.example.com/800.jpg 800w, https://cdn.example.com/1200.jpg 1200w'
    ),
    'https://cdn.example.com/1200.jpg'
  );

  assert.equal(
    pickBestSrcsetUrl(
      'https://cdn.example.com/1x.jpg 1x, https://cdn.example.com/2x.jpg 2x, https://cdn.example.com/3x.jpg 3x'
    ),
    'https://cdn.example.com/2x.jpg'
  );

  assert.equal(
    pickBestSrcsetUrl(
      'https://cdn.example.com/1x.jpg 1x, https://cdn.example.com/1.5x.jpg 1.5x'
    ),
    'https://cdn.example.com/1.5x.jpg'
  );
});

test('processCandidatePreview produces vision JPEG and thumbnail WebP from a single source decode', async () => {
  const bigPng = await sharp({
    create: {
      width: 2000,
      height: 2500,
      channels: 3,
      background: { r: 220, g: 215, b: 205 },
    },
  })
    .png()
    .toBuffer();

  const { vision, thumb } = await processCandidatePreview(bigPng);
  assert.equal(vision.mime, 'image/jpeg');
  assert.equal(thumb.mime, 'image/webp');

  const visionMeta = await sharp(Buffer.from(vision.data, 'base64')).metadata();
  const thumbMeta = await sharp(Buffer.from(thumb.data, 'base64')).metadata();

  assert.ok((visionMeta.width ?? 0) <= 512);
  assert.ok((visionMeta.height ?? 0) <= 640);
  assert.equal(visionMeta.width, 512);
  assert.equal(visionMeta.height, 640);

  assert.ok((thumbMeta.width ?? 0) <= 240);
  assert.ok((thumbMeta.height ?? 0) <= 300);
  assert.equal(thumbMeta.width, 240);
  assert.equal(thumbMeta.height, 300);
});

test('extractProductFromHtml extracts currency from JSON-LD offers, AggregateOffer, ProductGroup variants, and meta tags', () => {
  const offerHtml = `<!doctype html><html><head>
    <script type="application/ld+json">
      {"@type":"Product","name":"Chino Trousers","offers":{"@type":"Offer","price":"185.00","priceCurrency":"eur"}}
    </script>
  </head><body><h1>Chino Trousers</h1></body></html>`;
  const offerRes = extractProductFromHtml(
    offerHtml,
    'https://store.example.com/products/chino'
  );
  assert.equal(offerRes.price, 185);
  assert.equal(offerRes.currency, 'EUR');

  const aggHtml = `<!doctype html><html><head>
    <script type="application/ld+json">
      {"@type":"Product","name":"Wool Coat","offers":{"@type":"AggregateOffer","lowPrice":"210","priceCurrency":"gbp"}}
    </script>
  </head><body><h1>Wool Coat</h1></body></html>`;
  const aggRes = extractProductFromHtml(
    aggHtml,
    'https://store.example.com/products/coat'
  );
  assert.equal(aggRes.price, 210);
  assert.equal(aggRes.currency, 'GBP');

  const groupHtml = `<!doctype html><html><head>
    <script type="application/ld+json">
      {
        "@type":"ProductGroup",
        "name":"Selvedge Denim",
        "hasVariant":[
          {"@type":"Product","color":"Indigo","offers":{"@type":"Offer","price":"32000","priceCurrency":"jpy"}}
        ]
      }
    </script>
  </head><body><h1>Selvedge Denim</h1></body></html>`;
  const groupRes = extractProductFromHtml(
    groupHtml,
    'https://store.example.com/products/denim'
  );
  assert.equal(groupRes.price, 32000);
  assert.equal(groupRes.currency, 'JPY');

  const productMetaHtml = `<!doctype html><html><head>
    <meta property="og:title" content="Poplin Shirt" />
    <meta property="product:price:amount" content="120.50" />
    <meta property="product:price:currency" content="usd" />
  </head><body><h1>Poplin Shirt</h1></body></html>`;
  const productMetaRes = extractProductFromHtml(
    productMetaHtml,
    'https://store.example.com/products/shirt'
  );
  assert.equal(productMetaRes.price, 120.5);
  assert.equal(productMetaRes.currency, 'USD');

  const ogMetaHtml = `<!doctype html><html><head>
    <meta property="og:title" content="Cashmere Beanie" />
    <meta property="og:price:amount" content="95" />
    <meta property="og:price:currency" content="cad" />
  </head><body><h1>Cashmere Beanie</h1></body></html>`;
  const ogMetaRes = extractProductFromHtml(
    ogMetaHtml,
    'https://store.example.com/products/beanie'
  );
  assert.equal(ogMetaRes.price, 95);
  assert.equal(ogMetaRes.currency, 'CAD');
});

test('scrapeProductPage rejects direct images and non-HTML files with UNSUPPORTED_CONTENT', async () => {
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('.jpg')) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      });
    }) as typeof fetch;

    await assert.rejects(
      () => scrapeProductPage('https://1.1.1.1/assets/jacket.jpg'),
      (err: unknown) =>
        err instanceof ProductScrapeError &&
        err.code === 'UNSUPPORTED_CONTENT' &&
        /image/i.test(err.message)
    );

    await assert.rejects(
      () => scrapeProductPage('https://1.1.1.1/docs/lookbook.pdf'),
      (err: unknown) =>
        err instanceof ProductScrapeError &&
        err.code === 'UNSUPPORTED_CONTENT' &&
        !/image/i.test(err.message)
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('scrapeProductPage rejects empty JS-shell pages with EMPTY_CONTENT', async () => {
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        '<!doctype html><html><head></head><body><div id="root"></div><script src="/app.js"></script></body></html>',
        {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }
      )) as typeof fetch;

    await assert.rejects(
      () => scrapeProductPage('https://1.1.1.1/items/js-only'),
      (err: unknown) =>
        err instanceof ProductScrapeError && err.code === 'EMPTY_CONTENT'
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

