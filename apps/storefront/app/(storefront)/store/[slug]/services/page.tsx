// /services, where a service page's "Back to Services" leads: the catalogue, which lists the store's
// services next to its products. The title comes from ./layout.tsx. (It was a copy of the service
// detail page, which reads a slug this route does not have, so it always failed.)
import ProductsPage from '../products/page'

// Served from the CDN like the catalogue it renders; merchant edits call revalidateStore().
export const revalidate = 3600

export default ProductsPage
