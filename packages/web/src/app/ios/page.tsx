import { IosLab } from '../../components/ios/lab'
import { labRecordEnabled } from '../../lib/lab_trace_store'

export default async function IosPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const params = await searchParams
    const example =
        typeof params.example === 'string' ? params.example : 'ios-app-folder'
    // `?hud=1` mounts the instrument overlay; without it the lab carries none.
    // The recorder exists only when the server runs with ANI_LAB_RECORD=1 (D-G7);
    // without it the HUD measures and records nothing.
    const hud =
        params.hud === '1'
            ? {
                  canRecord: labRecordEnabled(process.env),
                  revision:
                      process.env.ANI_BUILD_REVISION ??
                      process.env.VERCEL_GIT_COMMIT_SHA ??
                      null,
              }
            : null
    return (
        <IosLab
            initial={example}
            isolated={params.isolated === '1'}
            hud={hud}
        />
    )
}
