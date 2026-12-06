#!/usr/bin/env node
/**
 * Import an Amazon Associates "Earnings" report into affiliate_earnings.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     node scripts/import-amazon-earnings.mjs <report.csv> <YYYY-MM> [--dry-run]
 *
 * Download from Associates Central → Reports → Earnings → Download (CSV),
 * one calendar month per file. Each row is mapped to a creator through
 * creator_affiliate_ids (network 'amazon', tracking_tag = the row's
 * Tracking ID). Rows on the master tag stay unattributed (creator_id null).
 *
 * Re-running for the same month replaces that month's PENDING rows, so a
 * corrected report can be re-imported. Locked months are refused.
 * The service-role key bypasses RLS: keep it out of the repo and the app.
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const [file, month, flag] = process.argv.slice(2)
const dryRun = flag === '--dry-run'
if (!file || !/^\d{4}-\d{2}$/.test(month ?? '')) {
  console.error('usage: import-amazon-earnings.mjs <report.csv> <YYYY-MM> [--dry-run]')
  process.exit(1)
}
const periodMonth = `${month}-01`

function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\t') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(v => v.trim() !== ''))
}

const norm = h => h.toLowerCase().replace(/[^a-z]/g, '')
const rows = parseCsv(readFileSync(file, 'utf8'))
// Amazon puts a title line above the header; find the real header row.
const headerIdx = rows.findIndex(r => r.some(h => norm(h) === 'trackingid'))
if (headerIdx < 0) throw new Error('No "Tracking ID" column found — is this the Earnings report?')
const header = rows[headerIdx].map(norm)
const col = (...names) => {
  const i = header.findIndex(h => names.includes(h))
  return i
}
const C = {
  tag: col('trackingid'),
  asin: col('asin'),
  title: col('name', 'title'),
  shipped: col('dateshipped', 'shipdate'),
  items: col('itemsshipped', 'shippeditems'),
  returns: col('returns', 'itemsreturned'),
  revenue: col('revenue'),
  fees: col('adfees', 'earnings', 'commission'),
}
for (const k of ['tag', 'fees']) if (C[k] < 0) throw new Error(`Missing column: ${k}`)

const num = v => Number(String(v ?? '').replace(/[$,\s]/g, '')) || 0
const at = (r, i) => (i >= 0 ? r[i]?.trim() : undefined)

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
})

const { data: ids, error: idsErr } = await supabase
  .from('creator_affiliate_ids').select('creator_id, tracking_tag').eq('network_id', 'amazon')
if (idsErr) throw idsErr
const creatorByTag = new Map(ids.map(r => [r.tracking_tag, r.creator_id]))

const records = rows.slice(headerIdx + 1).map(r => {
  const tag = at(r, C.tag)
  const shipped = at(r, C.shipped)
  return {
    network_id: 'amazon',
    period_month: periodMonth,
    tag_used: tag,
    creator_id: creatorByTag.get(tag) ?? null,
    item_ref: at(r, C.asin) ?? null,
    item_title: at(r, C.title)?.slice(0, 500) ?? null,
    shipped_at: shipped && !isNaN(Date.parse(shipped)) ? new Date(shipped).toISOString().slice(0, 10) : null,
    items_shipped: Math.trunc(num(at(r, C.items))),
    items_returned: Math.trunc(num(at(r, C.returns))),
    revenue: num(at(r, C.revenue)),
    commission: num(at(r, C.fees)),
  }
}).filter(r => r.tag_used)

const byCreator = {}
for (const r of records) {
  const k = r.creator_id ?? `(unattributed: ${r.tag_used})`
  byCreator[k] = Math.round(((byCreator[k] ?? 0) + r.commission) * 100) / 100
}
console.log(`${records.length} rows for ${periodMonth}`)
console.table(byCreator)
if (dryRun) process.exit(0)

const { count: locked } = await supabase.from('affiliate_earnings')
  .select('id', { count: 'exact', head: true })
  .eq('network_id', 'amazon').eq('period_month', periodMonth).neq('status', 'pending')
if (locked) throw new Error(`${periodMonth} already has ${locked} locked rows; refusing to overwrite`)

const { error: delErr } = await supabase.from('affiliate_earnings')
  .delete().eq('network_id', 'amazon').eq('period_month', periodMonth).eq('status', 'pending')
if (delErr) throw delErr
for (let i = 0; i < records.length; i += 500) {
  const { error } = await supabase.from('affiliate_earnings').insert(records.slice(i, i + 500))
  if (error) throw error
}
console.log('imported')
