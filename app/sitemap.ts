import type { MetadataRoute } from 'next'

const origin = 'https://elmont.ro'

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${origin}/` },
    { url: `${origin}/termeni-si-conditii` },
    { url: `${origin}/politica-de-confidentialitate` },
    { url: `${origin}/politica-cookies` },
  ]
}
