import { ReachLoader } from '@mcloud/ui/kit/reach/loader'

// Covers the org and store-settings layouts (session, picker data, store access) before the
// settings shell is on screen. Moving between settings pages uses settings/loading.tsx instead.
// The store dashboard is Reach-branded, so it gets the Reach logo animation, not web's BrandLoader.
export default function Loading() {
    return <ReachLoader fullscreen />
}
