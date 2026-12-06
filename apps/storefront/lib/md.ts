import { remark } from 'remark'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'

// Blog posts are rendered on app.mcloud.co.ke, the same origin as store settings and its session
// cookie, so a post must never carry script. Raw HTML in the Markdown is dropped (the editor's
// ReactMarkdown preview already ignores it), and link/image URLs are limited to safe schemes.

const SAFE_URL = /^(https?:|mailto:|tel:|\/|#|\.|[^:]*$)/i

type HastNode = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: HastNode[] }

function dropUnsafeUrls(node: HastNode): void {
    if (node.type === 'element' && node.properties) {
        for (const key of ['href', 'src']) {
            const value = node.properties[key]
            if (typeof value === 'string' && !SAFE_URL.test(value.replace(/[\u0000- ]/g, ''))) {
                delete node.properties[key]
            }
        }
    }
    node.children?.forEach(dropUnsafeUrls)
}

function rehypeSafeUrls() {
    return (tree: HastNode) => dropUnsafeUrls(tree)
}

export async function markdownToHtml(markdown: string): Promise<string> {
    const result = await remark()
        .use(remarkGfm)
        .use(remarkRehype)
        .use(rehypeSafeUrls)
        .use(rehypeStringify)
        .process(markdown)
    return result.toString()
}
