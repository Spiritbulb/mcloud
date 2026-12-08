// Root layout for the merchant area (/org/*). The customer-facing storefront has its
// own root layout in app/(storefront); the two never share a document, so merchant
// chrome (fonts, theme script, auth context) cannot leak onto a merchant's public site.
import type { Metadata, Viewport } from 'next'
import './globals.css'
// Reach's look (white and light grey), after globals.css so its tokens win (see the file's header).
import './reach-theme.css'
import { Geist_Mono, Lora, Nunito } from 'next/font/google'
import { Toaster } from '@mcloud/ui/kit/toast'
import { StagingBar } from '@/components/staging-bar'

const nunito = Nunito({ variable: '--font-nunito', subsets: ['latin'] })
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] })
const lora = Lora({ variable: '--font-lora', subsets: ['latin'], style: ['normal', 'italic'] })

export const metadata: Metadata = {
    title: 'Reach',
    // `favicon.ico` only works at the top of app/, and this app has one root layout per route group.
    // The tab icon is the SVG alone: the Reach app icon's R and bars, traced, on a transparent ground, with
    // the R dark or white to follow light/dark. A sized PNG next to it would win in Chrome, so reach.png
    // (the app icon cropped, opaque, 180px) is only the Apple icon. Bump ?v= when the drawing changes:
    // browsers cache favicons outside the page cache.
    icons: {
        icon: [{ url: '/brand/reach-icon.svg?v=3', type: 'image/svg+xml', sizes: 'any' }],
        apple: '/brand/reach.png',
    },
    robots: { index: false, follow: false },
}

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#F6F6F7' },
        { media: '(prefers-color-scheme: dark)', color: '#111113' },
    ],
}

// Same no-flash script as apps/web: sets `.dark` on <html> before first paint.
const noFlashThemeScript = `
(function () {
  try {
    var stored = localStorage.getItem('theme');
    var isDark = stored === 'dark' || stored === 'light'
      ? stored === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.classList.toggle('dark', isDark);
  } catch (e) {}
})();
`

export default function MerchantRootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html
            lang="en"
            suppressHydrationWarning
            className={`${nunito.variable} ${geistMono.variable} ${lora.variable}`}
        >
            <head>
                <script dangerouslySetInnerHTML={{ __html: noFlashThemeScript }} />
                <link
                    rel="stylesheet"
                    href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200"
                />
            </head>
            <body className="antialiased">
                <StagingBar />
                {children}
                <Toaster />
            </body>
        </html>
    )
}
