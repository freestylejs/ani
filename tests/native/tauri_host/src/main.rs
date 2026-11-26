//! Track B host: one Tauri window (WKWebView on macOS) loading the measurement
//! scenes the orchestrator serves.
//!
//! The window never pops up: the app is an accessory (no Dock icon) that never
//! asks to be activated over another app, the window is unfocused, not
//! focusable, undecorated, click-through, auxiliary (outside Stage Manager) and
//! floats in the bottom-left corner of the work area, so the compositor shows
//! it without taking anything from the user. The orchestrator's focus watcher
//! fails a run if the host is ever activated.
//!
//! `ANI_TRACKB_URL` names the page (default `http://127.0.0.1:4785/`). The web
//! view itself is Tauri's default: no preference, no private API, so what is
//! measured is what a Tauri app gets.

use tauri::{
    ActivationPolicy, LogicalSize, Manager, PhysicalPosition, RunEvent, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

/// The window's content size, logical points (the scenes are laid out for it).
const WIDTH: f64 = 480.0;
const HEIGHT: f64 = 80.0;
const MARGIN: f64 = 8.0;
const LABEL: &str = "stage";

/// Puts the window on screen without activating the app or taking focus.
///
/// The window is created hidden (Tauri's `show()` would make it key), marked
/// auxiliary so Stage Manager does not keep it off screen with the inactive
/// app's stage, and ordered in with `orderFrontRegardless`, which never
/// activates the app. Off screen, WebKit treats the page as hidden (no rAF).
fn order_front_quietly(window: &WebviewWindow) {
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
            (*ns_window).orderFrontRegardless();
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window.show();
}

fn main() {
    let url = std::env::var("ANI_TRACKB_URL").unwrap_or_else(|_| "http://127.0.0.1:4785/".into());
    let builder = tauri::Builder::default();
    // tao asks for activation at launch; without "ignoring other apps" the
    // request is refused while another app is active, so the host never
    // takes focus from the user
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
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .visible(false)
            .build()?;
            window.set_size(LogicalSize::new(WIDTH, HEIGHT))?;
            if let Some(monitor) = window.primary_monitor()? {
                let area = monitor.work_area();
                let scale = monitor.scale_factor();
                let x = area.position.x + (MARGIN * scale) as i32;
                let y = area.position.y + area.size.height as i32 - ((HEIGHT + MARGIN) * scale) as i32;
                window.set_position(PhysicalPosition::new(x, y))?;
            }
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
                order_front_quietly(&window);
            }
        }
    });
}
