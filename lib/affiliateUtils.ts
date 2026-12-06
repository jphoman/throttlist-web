/**
 * Affiliate links for Throttlist product tags — the ONE place links are built.
 *
 * Attribution is decided server-side at tap time, not baked into stored URLs:
 *   openAffiliateLink() → record_affiliate_click RPC (supabase/affiliate-attribution.sql)
 *   resolves the creator from the post/build owner, logs the click, and returns
 *   the tag to use: the creator's Amazon-issued Tracking ID if one is assigned,
 *   else Throttlist's master tag. Networks that allow sub-IDs also get the
 *   click id, so a sale maps to an exact click.
 *
 * Stored `trackingUrl`s from older posts are treated as plain product URLs:
 * any tag/ascsubtag/ref they carry is stripped and replaced.
 */
import * as WebBrowser from 'expo-web-browser'
import { supabase } from '@/lib/supabase'

export const AMAZON_TAG = 'throttlist-20'

const STRIPPED_PARAMS = ['tag', 'ascsubtag', 'ref', 'linkCode', 'linkId', 'camp', 'creative']
const RPC_TIMEOUT_MS = 1500

/** Internal id for a product_tags row. Never sent to a retailer. */
export function generateTrackingId(userId: string, buildId?: string): string {
  const uid = userId.replace(/-/g, '').slice(0, 8)
  const bid = buildId ? buildId.replace(/-/g, '').slice(0, 8) : '00000000'
  const rand = Math.random().toString(36).slice(2, 8)
  return `tl_${uid}_${bid}_${rand}`
}

function parse(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`)
  } catch {
    return null
  }
}

/** Product URL with every affiliate/tracking param removed. */
export function cleanProductUrl(rawUrl: string): string {
  const url = parse(rawUrl)
  if (!url) return rawUrl
  STRIPPED_PARAMS.forEach(p => url.searchParams.delete(p))
  return url.toString()
}

interface Attribution {
  tag_param?: string | null
  tag?: string | null
  subid_param?: string | null
  subid?: string | null
}

export function applyAttribution(rawUrl: string, a: Attribution): string {
  const url = parse(cleanProductUrl(rawUrl))
  if (!url) return rawUrl
  if (a.tag_param && a.tag) url.searchParams.set(a.tag_param, a.tag)
  if (a.subid_param && a.subid) url.searchParams.set(a.subid_param, a.subid)
  return url.toString()
}

/** Used when the click RPC is unreachable: master tag on Amazon, nothing elsewhere. */
function fallbackAttribution(rawUrl: string): Attribution {
  return isAmazonUrl(rawUrl) ? { tag_param: 'tag', tag: AMAZON_TAG } : {}
}

/**
 * Log the click, then open the attributed link. Never blocks the user for
 * more than RPC_TIMEOUT_MS; on failure the master-tag link still opens.
 */
export async function openAffiliateLink(opts: {
  url: string
  postId?: string | null
  buildId?: string | null
}): Promise<void> {
  const productUrl = cleanProductUrl(opts.url)
  let attribution = fallbackAttribution(productUrl)
  try {
    const rpc = (supabase as any).rpc('record_affiliate_click', {
      p_product_url: productUrl,
      p_post_id: opts.postId ?? null,
      p_build_id: opts.buildId ?? null,
    })
    const timeout = new Promise<{ data: null; error: Error }>(resolve =>
      setTimeout(() => resolve({ data: null, error: new Error('timeout') }), RPC_TIMEOUT_MS),
    )
    const { data, error } = await Promise.race([rpc, timeout])
    if (!error && data) attribution = data as Attribution
    else if (error) console.warn('[affiliate] click not recorded', error.message)
  } catch (err) {
    console.warn('[affiliate] click not recorded', err)
  }
  await WebBrowser.openBrowserAsync(applyAttribution(productUrl, attribution))
}

export function isAmazonUrl(url: string): boolean {
  const host = parse(url)?.hostname ?? ''
  return host === 'amazon.com' || host.endsWith('.amazon.com')
}

/** Readable domain (strips www.). */
export function extractDomain(url: string): string {
  return parse(url)?.hostname.replace(/^www\./, '') ?? ''
}
