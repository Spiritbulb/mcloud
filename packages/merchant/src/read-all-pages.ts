// Read every row of a query, page by page. PostgREST returns at most 1000 rows a request (the
// project's max-rows), and a read that stops at the first page silently undercounts. The query must
// have a stable order (e.g. .order('id')) for pages not to skip or repeat rows. Pure apart from the
// fetcher it is given.

export const PAGE_SIZE = 1000

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>

export async function readAllPages<T>(
    fetchPage: (from: number, to: number) => Page<T>,
    pageSize: number = PAGE_SIZE,
    /** Stop once this many rows are in (a page that must stay quick); `capped` then says so. */
    maxRows: number = Infinity,
): Promise<{ data: T[]; error: unknown; capped: boolean }> {
    const rows: T[] = []
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await fetchPage(from, from + pageSize - 1)
        if (error) return { data: rows, error, capped: false }
        rows.push(...(data ?? []))
        if (!data || data.length < pageSize) return { data: rows, error: null, capped: false }
        if (rows.length >= maxRows) return { data: rows.slice(0, maxRows), error: null, capped: true }
    }
}
