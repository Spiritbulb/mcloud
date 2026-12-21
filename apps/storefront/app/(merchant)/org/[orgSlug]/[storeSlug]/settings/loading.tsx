import { Loading } from '@mcloud/ui/kit/loading'

// Shown inside the settings shell (sidebar, or the phone tab bar, already on screen) while a settings page
// loads: the kit's spinner, centred in the content area. Before the shell exists, ../../../loading.tsx shows
// the Reach loader instead.
export default function SettingsLoading() {
    return <Loading page />
}
