import type { Metadata } from 'next'
import './globals.css'
import StatusBanner from '@mcloud/ui/status-banner'
import { StagingBar } from '@/components/staging-bar'

export const metadata: Metadata = {
    title: 'MCloud App',
    description: 'Powered by Menengai Cloud',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <body>
                <StagingBar />
                {children}
            </body>
        </html>
    )
}
