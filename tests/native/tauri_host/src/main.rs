//! Track B host: one Tauri window (WKWebView on macOS) loading the measurement
//! scenes the orchestrator serves.
//!
//! The app is an accessory (no Dock icon); its window is unfocused, not
//! focusable, undecorated, click-through, auxiliary (outside Stage Manager),
//! and ordered behind every other window at normal level, at the spot the
//! orchestrator found free of other apps' windows (`ANI_TRACKB_POSITION`,
//! logical points from the top-left of the main screen). It is never raised:
//! where another window covers it, it is simply not seen. The orchestrator's
//! watcher fails the session on any activation or z-order violation.
//!
//! `ANI_TRACKB_URL` names the page (default `http://127.0.0.1:4785/`). The web
//! view itself is Tauri's default: no preference, no private API, so what is
//! measured is what a Tauri app gets.

use tauri::{
    ActivationPolicy, LogicalPosition, LogicalSize, Manager, RunEvent, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

/// The window's content size, logical points (the scenes are laid out for it).
const WIDTH: f64 = 480.0;
const HEIGHT: f64 = 40.0;
const LABEL: &str = "stage";

/// Puts the window on screen without activating the app or taking focus.
///
/// The window is created hidden (Tauri's `show()` would make it key), marked
/// auxiliary so Stage Manager does not keep it off screen with the inactive
/// app's stage, and ordered behind other windows without activation.
fn order_back_quietly(window: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    if let Ok(ns_window) = window.ns_window() {
        let ns_window = ns_window as *const objc2_app_kit::NSWindow;
        // SAFETY: Tauri returns this window's live NSWindow; called on the main thread.
        use objc2_app_kit::NSWindowCollectionBehavior as B;
        unsafe {
            // auxiliary: outside Stage Manager's stages, which keep a
            // background-only app's ordinary window off screen
            (*ns_window).setCollectionBehavior(
                B::CanJoinAllSpaces | B::Stationary | B::IgnoresCycle | B::FullScreenAuxiliary | B::Auxiliary,
            );
            (*ns_window).orderBack(None);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window.show();
}

fn main() {
    let url = std::env::var("ANI_TRACKB_URL").unwrap_or_else(|_| "http://127.0.0.1:4785/".into());
    let position: Vec<f64> = std::env::var("ANI_TRACKB_POSITION")
        .expect("ANI_TRACKB_POSITION names the free spot (x,top)")
        .split(',')
        .map(|v| v.trim().parse().expect("ANI_TRACKB_POSITION is x,top"))
        .collect();
    assert_eq!(position.len(), 2, "ANI_TRACKB_POSITION is x,top");
    let builder = tauri::Builder::default();
    // tao still requests activation at launch; do not ask it to override
    // the foreground app. The watcher must verify the actual outcome.
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(false);
    let app = builder
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(ActivationPolicy::Accessory);
            let window = WebviewWindowBuilder::new(
                app,
                LABEL,
                WebviewUrl::External(url.parse().expect("ANI_TRACKB_URL is a URL")),
            )
            .title("Ani Track B")
            .inner_size(WIDTH, HEIGHT)
            .resizable(false)
            .decorations(false)
            .shadow(false)
            .always_on_top(false)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .visible(false)
            .build()?;
            window.set_size(LogicalSize::new(WIDTH, HEIGHT))?;
            window.set_position(LogicalPosition::new(position[0], position[1]))?;
            window.set_ignore_cursor_events(true)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the Track B host builds");
    app.run(|handle, event| {
        // order the window in once the event loop runs (in setup it is undone
        // by the builder's visibility being applied afterwards)
        if let RunEvent::Ready = event {
            if let Some(window) = handle.get_webview_window(LABEL) {
                order_back_quietly(&window);
            }
        }
    });
}
