/**
 * post-build.js — runs after `expo export --platform web`
 *
 * 1. Copies fav-icon.ico → dist/favicon.ico
 * 2. Injects <link rel="icon"> + correct <title> into dist/index.html
 *    (Expo metro bundler generates its own index.html, ignoring web/index.html)
 * 3. Moves the app shell to dist/app.html and serves the marketing page
 *    (public/landing.html) at /. vercel.json rewrites every other path to
 *    /app.html, so deep links like /feed and /signup still load the app.
 */

const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const distDir = path.join(root, 'dist')
const srcIco = path.join(root, 'fav-icon.ico')
const destIco = path.join(distDir, 'favicon.ico')
const indexHtml = path.join(distDir, 'index.html')

// 1. Copy favicon
if (fs.existsSync(srcIco)) {
  fs.copyFileSync(srcIco, destIco)
  console.log('✓ Copied fav-icon.ico → dist/favicon.ico')
} else {
  console.warn('⚠ fav-icon.ico not found, skipping favicon copy')
}

// 2. Patch index.html
if (fs.existsSync(indexHtml)) {
  let html = fs.readFileSync(indexHtml, 'utf8')

  // Inject favicon link after viewport meta if not already present
  if (!html.includes('rel="icon"')) {
    html = html.replace(
      /(<meta name="viewport"[^>]*\/>)/,
      '$1\n    <link rel="icon" type="image/x-icon" href="/favicon.ico" />'
    )
  }

  // Fix title
  html = html.replace(
    /<title>Throttlist<\/title>/,
    '<title>Throttlist - Show off your Build!</title>'
  )

  fs.writeFileSync(indexHtml, html, 'utf8')
  console.log('✓ Patched dist/index.html (favicon link + title)')
} else {
  console.error('✗ dist/index.html not found')
  process.exit(1)
}

// 3. Landing page at /, app shell at /app.html
const landing = path.join(distDir, 'landing.html')
if (!fs.existsSync(landing)) {
  console.error('✗ dist/landing.html not found (expected from public/landing.html)')
  process.exit(1)
}
fs.renameSync(indexHtml, path.join(distDir, 'app.html'))
fs.renameSync(landing, indexHtml)
console.log('✓ Landing page → dist/index.html, app shell → dist/app.html')
