'use client'
import { useState } from 'react'

export function CopyableIp({ ip }: { ip: string }) {
    const [copied, setCopied] = useState(false)

    return (
        <button
            onClick={() => {
                navigator.clipboard.writeText(ip)
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
            }}
            className="font-mono text-muted-foreground hover:text-primary transition-colors cursor-pointer"
            title="Click to copy"
        >
            {copied ? 'Copied!' : ip}
        </button>
    )
}
/** Copyable text in a code block, for commands such as the ssh line. */
export function CopyableText({ text, label = 'Copy' }: { text: string; label?: string }) {
    const [copied, setCopied] = useState(false)

    return (
        <div className="flex items-center gap-2 rounded-md bg-muted/50 py-1.5 pl-3 pr-1.5">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[13px] text-foreground">{text}</code>
            <button
                type="button"
                onClick={() => {
                    navigator.clipboard.writeText(text).then(() => {
                        setCopied(true)
                        setTimeout(() => setCopied(false), 1500)
                    }, () => {})
                }}
                className="shrink-0 rounded px-2 py-1 text-[13px] font-medium text-primary hover:bg-muted"
            >
                {copied ? 'Copied' : label}
            </button>
        </div>
    )
}
