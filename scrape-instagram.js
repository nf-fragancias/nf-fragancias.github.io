const { chromium } = require('playwright');

async function scrapeInstagram(handle) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();

  try {
    console.log(`Accessing https://www.instagram.com/${handle}/`);
    await page.goto(`https://www.instagram.com/${handle}/`, { waitUntil: 'networkidle', timeout: 30000 });

    // Check if login wall appeared
    const loginWall = await page.$('input[name="username"]');
    if (loginWall) {
      console.log('LOGIN_REQUIRED');
      await browser.close();
      return null;
    }

    await page.waitForSelector('header', { timeout: 10000 });

    const data = await page.evaluate(() => {
      const result = {};

      // Username / full name
      const h2 = document.querySelector('h2');
      if (h2) result.username = h2.innerText;

      const h1 = document.querySelector('h1');
      if (h1) result.fullName = h1.innerText;

      // Bio
      const bio = document.querySelector('span._ap3a') || document.querySelector('div.-vDIg span') || document.querySelector('h1 + span + span');
      if (bio) result.bio = bio.innerText;

      // Profile picture
      const profileImg = document.querySelector('img[data-testid="user-avatar"]') ||
        document.querySelector('header img') ||
        document.querySelector('img[alt*="photo"]');
      if (profileImg) result.profilePic = profileImg.src;

      // Stats (posts, followers, following)
      const stats = [...document.querySelectorAll('li')].filter(li => li.querySelector('span'));
      const statTexts = stats.map(li => li.innerText.trim()).filter(t => t.length > 0 && t.length < 50);
      result.stats = statTexts;

      // Post images
      const imgs = [...document.querySelectorAll('article img, div[role="button"] img')];
      result.postImages = imgs.slice(0, 9).map(img => img.src);

      // Verified badge
      result.verified = !!document.querySelector('[aria-label="Verificada"]') || !!document.querySelector('[aria-label="Verified"]');

      return result;
    });

    console.log(JSON.stringify(data, null, 2));
    await browser.close();
    return data;
  } catch (err) {
    console.error('ERROR:', err.message);
    await browser.close();
    return null;
  }
}

scrapeInstagram(process.argv[2] || 'nf.fragancias');
