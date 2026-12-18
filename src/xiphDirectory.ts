export type Station = { name: string; genre: string; location: string; streamUrl: string }

export type DirectoryPage = { stations: Station[]; nextPage: string | null }

export function parseChristmasDirectoryPage(markup: string, pageUrl: string): DirectoryPage {
  const document = new DOMParser().parseFromString(markup, 'text/html')
  const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
  const stations: Station[] = []

  for (const link of document.querySelectorAll('a')) {
    const labels = [link.textContent, link.getAttribute('aria-label'), link.getAttribute('title')]
      .filter(Boolean)
      .map((label) => label!.trim().toLowerCase())
    if (!labels.some((label) => /^play\b/.test(label))) continue

    const streamUrl = new URL(link.getAttribute('href') ?? '', pageUrl)
    if (!['http:', 'https:'].includes(streamUrl.protocol) || streamUrl.hostname === 'dir.xiph.org') continue

    const title = [...headings].reverse().find((heading) =>
      Boolean(heading.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING),
    )?.textContent?.trim()
    if (!title) continue

    stations.push({ name: title, genre: 'Christmas', location: 'Icecast directory', streamUrl: streamUrl.href })
  }

  const nextLink = document.querySelector<HTMLAnchorElement>('a[rel~="next"]')
    ?? [...document.querySelectorAll('a')].find((link) => {
      const label = `${link.textContent} ${link.getAttribute('aria-label') ?? ''}`.trim().toLowerCase()
      return /^next(?:\b|\s)/.test(label) || /^(?:›|»|→)$/.test(link.textContent?.trim() ?? '')
    })
  const nextPageUrl = nextLink?.getAttribute('href')
    ? new URL(nextLink.getAttribute('href')!, pageUrl)
    : null
  const nextPage = nextPageUrl && nextPageUrl.hostname === 'dir.xiph.org'
    ? `/api/xiph${nextPageUrl.pathname}${nextPageUrl.search}`
    : null

  return { stations, nextPage }
}

export async function fetchChristmasStations(fetcher: typeof fetch = fetch): Promise<Station[]> {
  let pagePath: string | null = '/api/xiph/genres/Christmas'
  const stations = new Map<string, Station>()
  const visitedPages = new Set<string>()

  while (pagePath && !visitedPages.has(pagePath)) {
    visitedPages.add(pagePath)
    const response = await fetcher(pagePath)
    if (!response.ok) throw new Error(`Directory request failed (${response.status})`)

    const markup = await response.text()
    const upstreamUrl = new URL(pagePath.replace(/^\/api\/xiph/, ''), 'https://dir.xiph.org')
    const page = parseChristmasDirectoryPage(markup, upstreamUrl.href)
    for (const station of page.stations) {
      if (!stations.has(station.streamUrl)) stations.set(station.streamUrl, station)
    }
    pagePath = page.nextPage
  }

  return [...stations.values()]
}
