#!/usr/bin/env node

/**
 * ADA Auto-Scanner — watches ALL Chrome tabs via CDP
 * Automatically scans every page you navigate to.
 * Usage: node watch.js
 * Requires Chrome launched via: ./open-chrome.sh
 */

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

const REPORTS_DIR = path.join(require('os').homedir(), 'ada-reports');
if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });

const CDP_HOST = 'http://localhost:9222';
const POLL_MS = 1000;
const SETTLE_MS = 2000; // wait after URL change before scanning

const SKIP_PATTERNS = [
  /^chrome:/,
  /^about:/,
  /^devtools:/,
  /^chrome-extension:/,
  /^data:/,
];

function slugify(url) {
  return url
    .replace(/https?:\/\/[^@]+@/, '')
    .replace(/https?:\/\//, '')
    .replace(/[/?&=]/g, '-')
    .replace(/[^a-z0-9-]/gi, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { resolve(null); }
      });
    }).on('error', reject);
  });
}

function severityColor(impact) {
  return { critical: '#d93025', serious: '#e8710a', moderate: '#f5a623', minor: '#4a90d9' }[impact] || '#888';
}

function escapeHTML(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function generateHTML(results, url, timestamp) {
  const { violations, passes, incomplete } = results;
  const critical = violations.filter(v => v.impact === 'critical');
  const serious  = violations.filter(v => v.impact === 'serious');
  const moderate = violations.filter(v => v.impact === 'moderate');
  const minor    = violations.filter(v => v.impact === 'minor');
  const score = Math.max(0, Math.round(100 - (critical.length * 10 + serious.length * 5 + moderate.length * 2 + minor.length)));
  const scoreColor = score >= 90 ? '#2e7d32' : score >= 75 ? '#e65100' : '#c62828';

  function renderViolations(list) {
    if (!list.length) return '<p class="empty">None</p>';
    return list.map(v => `
      <div class="violation">
        <div class="violation-header">
          <span class="badge" style="background:${severityColor(v.impact)}">${v.impact.toUpperCase()}</span>
          <strong>${escapeHTML(v.id)}</strong>
          <span class="vtitle">${escapeHTML(v.help)}</span>
          <a class="wlink" href="${escapeHTML(v.helpUrl)}" target="_blank">WCAG ↗</a>
        </div>
        <p class="vdesc">${escapeHTML(v.description)}</p>
        ${v.nodes.map(n => `
          <div class="node">
            <code class="target">${escapeHTML(n.target.join(', '))}</code>
            <code class="html">${escapeHTML(n.html)}</code>
            <div class="fix">💡 ${escapeHTML(n.failureSummary || '')}</div>
          </div>`).join('')}
      </div>`).join('');
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>ADA — ${escapeHTML(slugify(url))}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f5f5f5;color:#222}
.hdr{background:#1a1a2e;color:#fff;padding:20px 28px}
.hdr h1{font-size:18px;margin-bottom:4px}
.hdr .url{font-size:12px;color:#aaa;word-break:break-all}
.hdr .ts{font-size:11px;color:#888;margin-top:3px}
.summary{display:flex;gap:12px;padding:20px 28px;flex-wrap:wrap}
.card{background:#fff;border-radius:8px;padding:16px 20px;flex:1;min-width:100px;box-shadow:0 1px 4px rgba(0,0,0,.08);text-align:center}
.card .num{font-size:32px;font-weight:700}
.card .lbl{font-size:11px;color:#666;margin-top:3px}
.content{padding:0 28px 32px}
.sec{background:#fff;border-radius:8px;margin-bottom:14px;box-shadow:0 1px 4px rgba(0,0,0,.08);overflow:hidden}
.sec-title{padding:12px 18px;font-size:14px;font-weight:600;border-bottom:1px solid #eee}
.grp-title{padding:8px 18px;font-size:11px;font-weight:700;color:#777;text-transform:uppercase;letter-spacing:.5px;background:#fafafa}
.violation{border-bottom:1px solid #f0f0f0;padding:12px 18px}
.violation:last-child{border-bottom:none}
.violation-header{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px}
.badge{color:#fff;padding:2px 7px;border-radius:3px;font-size:10px;font-weight:700}
.vtitle{flex:1;font-size:13px}
.wlink{font-size:11px;color:#1565c0;text-decoration:none}
.vdesc{font-size:12px;color:#666;margin-bottom:7px}
.node{background:#fafafa;border:1px solid #eee;border-radius:5px;padding:7px 10px;margin-bottom:5px;font-size:11px}
code.target{background:#e8f0fe;padding:2px 5px;border-radius:3px;color:#1a237e;display:block;margin-bottom:3px;word-break:break-all}
code.html{background:#f3e5f5;padding:2px 5px;border-radius:3px;color:#4a148c;display:block;margin-bottom:3px;word-break:break-all}
.fix{color:#2e7d32}
.empty{padding:14px 18px;color:#2e7d32;font-size:13px}
</style>
</head>
<body>
<div class="hdr">
  <h1>ADA Accessibility Report</h1>
  <div class="url">📄 ${escapeHTML(url)}</div>
  <div class="ts">Scanned: ${timestamp}</div>
</div>
<div class="summary">
  <div class="card"><div class="num" style="color:${scoreColor}">${score}</div><div class="lbl">Score</div></div>
  <div class="card" style="border-top:3px solid #d93025"><div class="num" style="color:#d93025">${critical.length}</div><div class="lbl">🔴 Critical</div></div>
  <div class="card" style="border-top:3px solid #e8710a"><div class="num" style="color:#e8710a">${serious.length}</div><div class="lbl">🟠 Serious</div></div>
  <div class="card" style="border-top:3px solid #f5a623"><div class="num" style="color:#f5a623">${moderate.length}</div><div class="lbl">🟡 Moderate</div></div>
  <div class="card" style="border-top:3px solid #4a90d9"><div class="num" style="color:#4a90d9">${minor.length}</div><div class="lbl">🔵 Minor</div></div>
  <div class="card" style="border-top:3px solid #2e7d32"><div class="num" style="color:#2e7d32">${passes.length}</div><div class="lbl">✅ Passed</div></div>
</div>
<div class="content">
  ${violations.length === 0
    ? `<div class="sec"><div class="empty">✅ No violations found!</div></div>`
    : `<div class="sec">
        <div class="sec-title">❌ Violations (${violations.length})</div>
        ${critical.length  ? `<div class="grp-title">🔴 Critical (${critical.length})</div>${renderViolations(critical)}` : ''}
        ${serious.length   ? `<div class="grp-title">🟠 Serious (${serious.length})</div>${renderViolations(serious)}` : ''}
        ${moderate.length  ? `<div class="grp-title">🟡 Moderate (${moderate.length})</div>${renderViolations(moderate)}` : ''}
        ${minor.length     ? `<div class="grp-title">🔵 Minor (${minor.length})</div>${renderViolations(minor)}` : ''}
       </div>`}
  ${incomplete.length > 0
    ? `<div class="sec">
        <div class="sec-title">⚠️ Needs Manual Review (${incomplete.length})</div>
        ${renderViolations(incomplete)}
       </div>` : ''}
</div>
</body></html>`;
}

async function scanTab(tabWsUrl, url) {
  // Use a fresh Playwright connection to this specific tab
  const browser = await chromium.connectOverCDP(CDP_HOST);
  const contexts = browser.contexts();
  const pages = contexts.flatMap(c => c.pages());

  // Find the page matching this tab's URL
  let page = pages.find(p => p.url() === url);
  if (!page) {
    // Wrap it directly via CDP tab websocket
    page = pages[0]; // fallback
  }
  if (!page) { await browser.close(); return; }

  const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(axeSource);

  const results = await page.evaluate(async () => {
    return await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }
    });
  });

  await browser.close();
  return results;
}

async function watch() {
  console.log(chalk.bold.blue('\n🔍 ADA Auto-Scanner\n'));
  console.log(chalk.gray('   Watching all Chrome tabs — reports save to ~/ada-reports/'));
  console.log(chalk.gray('   Press Ctrl+C to stop\n'));

  // Verify Chrome is running
  try {
    await get(`${CDP_HOST}/json/version`);
  } catch {
    console.log(chalk.red('❌ Cannot connect to Chrome on port 9222.'));
    console.log(chalk.yellow('   Run this first: /Users/PM0/ada-tool/open-chrome.sh\n'));
    process.exit(1);
  }

  const lastUrlPerTab = {};
  const settleTimers = {};
  const scanning = new Set();

  console.log(chalk.green('👀 Watching... navigate to any page in Chrome to auto-scan.\n'));

  while (true) {
    await new Promise(r => setTimeout(r, POLL_MS));

    let tabs;
    try {
      tabs = await get(`${CDP_HOST}/json`);
    } catch { continue; }

    if (!tabs) continue;

    const pageTabs = tabs.filter(t => t.type === 'page');

    for (const tab of pageTabs) {
      const { id, url, webSocketDebuggerUrl } = tab;
      if (!url || SKIP_PATTERNS.some(p => p.test(url))) continue;
      if (scanning.has(id)) continue;
      if (lastUrlPerTab[id] === url) continue;

      // URL changed for this tab
      lastUrlPerTab[id] = url;

      // Debounce — wait for page to settle
      clearTimeout(settleTimers[id]);
      settleTimers[id] = setTimeout(async () => {
        if (scanning.has(id)) return;
        scanning.add(id);

        console.log(chalk.cyan(`\n🔍 Scanning: ${url}`));
        try {
          const results = await scanTab(webSocketDebuggerUrl, url);
          if (!results) throw new Error('No results returned');

          const v = results.violations;
          const critical = v.filter(x => x.impact === 'critical').length;
          const serious  = v.filter(x => x.impact === 'serious').length;
          const moderate = v.filter(x => x.impact === 'moderate').length;
          const minor    = v.filter(x => x.impact === 'minor').length;
          const total = critical + serious + moderate + minor;

          const timestamp = new Date().toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
          const slug = slugify(url);
          const filepath = path.join(REPORTS_DIR, `${slug}.html`);
          fs.writeFileSync(filepath, generateHTML(results, url, timestamp));

          const status = total === 0 ? chalk.green('✅ No violations') : chalk.red(`❌ ${total} violation${total > 1 ? 's' : ''}`);
          console.log(`   ${status}  🔴${critical} 🟠${serious} 🟡${moderate} 🔵${minor}`);
          console.log(`   📁 ${chalk.underline(filepath)}`);

          const { default: open } = await import('open');
          await open(filepath);

        } catch (err) {
          console.log(chalk.yellow(`   ⚠️  Scan failed: ${err.message}`));
        }

        scanning.delete(id);
      }, SETTLE_MS);
    }
  }
}

watch().catch(err => {
  console.error(chalk.red('\nFatal error:'), err.message);
  process.exit(1);
});
