#!/usr/bin/env node

/**
 * ADA Accessibility Scanner
 * Usage:
 *   node scan.js                    — scans current Chrome tab (must launch Chrome with --remote-debugging-port=9222)
 *   node scan.js https://url.com    — opens URL, scans it, saves report
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

const REPORTS_DIR = path.join(require('os').homedir(), 'ada-reports');
const TARGET_URL = process.argv[2] || null;
const CONNECT_TO_EXISTING = !TARGET_URL;

// Ensure reports folder exists
if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });

function slugify(url) {
  return url
    .replace(/https?:\/\/[^@]+@/, '') // strip basic auth credentials
    .replace(/https?:\/\//, '')
    .replace(/[/?&=]/g, '-')
    .replace(/[^a-z0-9-]/gi, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function severityColor(impact) {
  const map = { critical: '#d93025', serious: '#e8710a', moderate: '#f5a623', minor: '#4a90d9' };
  return map[impact] || '#888';
}

function severityIcon(impact) {
  const map = { critical: '🔴', serious: '🟠', moderate: '🟡', minor: '🔵' };
  return map[impact] || '⚪';
}

function generateHTML(results, url, timestamp) {
  const { violations, passes, incomplete } = results;

  const violationCount = violations.length;
  const passCount = passes.length;
  const incompleteCount = incomplete.length;

  // Group violations by impact
  const critical = violations.filter(v => v.impact === 'critical');
  const serious  = violations.filter(v => v.impact === 'serious');
  const moderate = violations.filter(v => v.impact === 'moderate');
  const minor    = violations.filter(v => v.impact === 'minor');

  const score = Math.max(0, Math.round(100 - (critical.length * 10 + serious.length * 5 + moderate.length * 2 + minor.length)));

  const scoreColor = score >= 90 ? '#2e7d32' : score >= 75 ? '#e65100' : '#c62828';

  function renderViolations(list) {
    if (!list.length) return '<p style="color:#666;padding:12px">None</p>';
    return list.map(v => `
      <div class="violation">
        <div class="violation-header">
          <span class="badge" style="background:${severityColor(v.impact)}">${v.impact.toUpperCase()}</span>
          <strong>${v.id}</strong>
          <span class="violation-title">${v.help}</span>
          <a class="wcag-link" href="${v.helpUrl}" target="_blank">WCAG Reference ↗</a>
        </div>
        <p class="violation-desc">${v.description}</p>
        <div class="nodes">
          ${v.nodes.map(n => `
            <div class="node">
              <div class="node-target"><code>${n.target.join(', ')}</code></div>
              <div class="node-html"><code>${escapeHTML(n.html)}</code></div>
              <div class="node-fix">💡 ${n.failureSummary ? n.failureSummary.replace(/\n/g, '<br>') : ''}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `).join('');
  }

  function escapeHTML(str) {
    return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ADA Report — ${escapeHTML(url)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f5f5f5; color: #222; }
  .header { background: #1a1a2e; color: white; padding: 24px 32px; }
  .header h1 { font-size: 22px; margin-bottom: 6px; }
  .header .url { font-size: 13px; color: #aaa; word-break: break-all; }
  .header .ts { font-size: 12px; color: #888; margin-top: 4px; }
  .summary { display: flex; gap: 16px; padding: 24px 32px; flex-wrap: wrap; }
  .card { background: white; border-radius: 8px; padding: 20px 28px; flex: 1; min-width: 140px; box-shadow: 0 1px 4px rgba(0,0,0,.08); text-align: center; }
  .card .num { font-size: 40px; font-weight: 700; }
  .card .label { font-size: 13px; color: #666; margin-top: 4px; }
  .score-card .num { color: ${scoreColor}; }
  .content { padding: 0 32px 40px; }
  .section { background: white; border-radius: 8px; margin-bottom: 20px; box-shadow: 0 1px 4px rgba(0,0,0,.08); overflow: hidden; }
  .section-title { padding: 16px 20px; font-size: 16px; font-weight: 600; border-bottom: 1px solid #eee; display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .section-title .count { background: #eee; border-radius: 12px; padding: 2px 10px; font-size: 12px; color: #555; }
  .violation { border-bottom: 1px solid #f0f0f0; padding: 16px 20px; }
  .violation:last-child { border-bottom: none; }
  .violation-header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
  .badge { color: white; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; }
  .violation-title { flex: 1; font-size: 14px; }
  .wcag-link { font-size: 12px; color: #1565c0; text-decoration: none; }
  .violation-desc { font-size: 13px; color: #555; margin-bottom: 10px; }
  .nodes { display: flex; flex-direction: column; gap: 8px; }
  .node { background: #fafafa; border: 1px solid #eee; border-radius: 6px; padding: 10px 14px; font-size: 12px; }
  .node-target { color: #555; margin-bottom: 4px; }
  .node-target code { background: #e8f0fe; padding: 2px 6px; border-radius: 3px; color: #1a237e; }
  .node-html code { background: #f3e5f5; padding: 2px 6px; border-radius: 3px; color: #4a148c; word-break: break-all; }
  .node-fix { margin-top: 6px; color: #2e7d32; font-size: 12px; }
  .impact-group { padding: 12px 20px 0; }
  .impact-group-title { font-size: 13px; font-weight: 600; color: #555; margin-bottom: 8px; text-transform: uppercase; letter-spacing: .5px; }
  details summary { list-style: none; }
  details summary::-webkit-details-marker { display: none; }
</style>
</head>
<body>
<div class="header">
  <h1>ADA Accessibility Report</h1>
  <div class="url">📄 ${escapeHTML(url)}</div>
  <div class="ts">Generated: ${timestamp}</div>
</div>

<div class="summary">
  <div class="card score-card">
    <div class="num">${score}</div>
    <div class="label">ADA Score</div>
  </div>
  <div class="card" style="border-top: 3px solid #d93025">
    <div class="num" style="color:#d93025">${critical.length}</div>
    <div class="label">🔴 Critical</div>
  </div>
  <div class="card" style="border-top: 3px solid #e8710a">
    <div class="num" style="color:#e8710a">${serious.length}</div>
    <div class="label">🟠 Serious</div>
  </div>
  <div class="card" style="border-top: 3px solid #f5a623">
    <div class="num" style="color:#f5a623">${moderate.length}</div>
    <div class="label">🟡 Moderate</div>
  </div>
  <div class="card" style="border-top: 3px solid #4a90d9">
    <div class="num" style="color:#4a90d9">${minor.length}</div>
    <div class="label">🔵 Minor</div>
  </div>
  <div class="card" style="border-top: 3px solid #2e7d32">
    <div class="num" style="color:#2e7d32">${passCount}</div>
    <div class="label">✅ Passed</div>
  </div>
  <div class="card" style="border-top: 3px solid #888">
    <div class="num" style="color:#888">${incompleteCount}</div>
    <div class="label">⚠️ Needs Review</div>
  </div>
</div>

<div class="content">

  ${violationCount === 0 ? `
    <div class="section">
      <div class="section-title" style="color:#2e7d32">✅ No violations found on this page!</div>
    </div>
  ` : `
    <details open>
      <summary>
        <div class="section">
          <div class="section-title">❌ Violations <span class="count">${violationCount}</span></div>
        </div>
      </summary>
      <div class="section" style="margin-top:-16px;border-radius:0 0 8px 8px">
        ${critical.length ? `<div class="impact-group"><div class="impact-group-title">🔴 Critical (${critical.length})</div></div>${renderViolations(critical)}` : ''}
        ${serious.length  ? `<div class="impact-group"><div class="impact-group-title">🟠 Serious (${serious.length})</div></div>${renderViolations(serious)}`  : ''}
        ${moderate.length ? `<div class="impact-group"><div class="impact-group-title">🟡 Moderate (${moderate.length})</div></div>${renderViolations(moderate)}` : ''}
        ${minor.length    ? `<div class="impact-group"><div class="impact-group-title">🔵 Minor (${minor.length})</div></div>${renderViolations(minor)}`    : ''}
      </div>
    </details>
  `}

  ${incompleteCount > 0 ? `
    <details>
      <summary>
        <div class="section">
          <div class="section-title">⚠️ Needs Manual Review <span class="count">${incompleteCount}</span></div>
        </div>
      </summary>
      <div class="section" style="margin-top:-16px;border-radius:0 0 8px 8px">
        ${renderViolations(incomplete)}
      </div>
    </details>
  ` : ''}

</div>
</body>
</html>`;
}

async function run() {
  console.log(chalk.bold.blue('\n🔍 ADA Accessibility Scanner\n'));

  let browser, page, url;

  if (CONNECT_TO_EXISTING) {
    // Connect to already-running Chrome (must be launched with --remote-debugging-port=9222)
    try {
      browser = await chromium.connectOverCDP('http://localhost:9222');
      const contexts = browser.contexts();
      const pages = contexts.flatMap(c => c.pages());
      page = pages[pages.length - 1]; // last active tab
      url = page.url();
      console.log(chalk.cyan(`📄 Scanning current tab: ${url}`));
    } catch (e) {
      console.log(chalk.red('❌ Could not connect to Chrome on port 9222.'));
      console.log(chalk.yellow('   Launch Chrome with: open -a "Google Chrome" --args --remote-debugging-port=9222'));
      console.log(chalk.yellow('   Or pass a URL: node scan.js https://parking.com/\n'));
      process.exit(1);
    }
  } else {
    // Launch new browser and navigate to URL
    url = TARGET_URL;
    console.log(chalk.cyan(`📄 Opening: ${url}`));
    browser = await chromium.launch({ headless: false });
    const context = await browser.newContext({
      httpCredentials: { username: 'admin', password: 'kKdX6N15' }
    });
    page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    url = page.url(); // capture redirected URL
  }

  console.log(chalk.cyan('⚙️  Running axe-core accessibility scan...'));

  // Inject axe-core and run
  const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(axeSource);

  const results = await page.evaluate(async () => {
    return await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }
    });
  });

  const timestamp = new Date().toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
  const slug = slugify(url);
  const filename = `${slug}.html`;
  const filepath = path.join(REPORTS_DIR, filename);

  const html = generateHTML(results, url, timestamp);
  fs.writeFileSync(filepath, html);

  // Console summary
  const v = results.violations;
  const critical = v.filter(x => x.impact === 'critical').length;
  const serious  = v.filter(x => x.impact === 'serious').length;
  const moderate = v.filter(x => x.impact === 'moderate').length;
  const minor    = v.filter(x => x.impact === 'minor').length;

  console.log(chalk.green(`\n✅ Scan complete!\n`));
  console.log(`  🔴 Critical : ${chalk.bold(critical)}`);
  console.log(`  🟠 Serious  : ${chalk.bold(serious)}`);
  console.log(`  🟡 Moderate : ${chalk.bold(moderate)}`);
  console.log(`  🔵 Minor    : ${chalk.bold(minor)}`);
  console.log(`  ✅ Passed   : ${chalk.bold(results.passes.length)}`);
  console.log(`\n📁 Report saved: ${chalk.underline(filepath)}\n`);

  // Open report in browser
  const { default: open } = await import('open');
  await open(filepath);

  if (!CONNECT_TO_EXISTING) await browser.close();
}

run().catch(err => {
  console.error(chalk.red('Error:'), err.message);
  process.exit(1);
});
