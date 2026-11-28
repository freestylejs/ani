//! Track B host: one Tauri window (WKWebView on macOS) loading the measurement
//! scenes the orchestrator serves.
//!
//! The app launches with the `Prohibited` activation policy, so the activation
//! request tao makes when the app finishes launching cannot activate it (a
//! prohibited app can never become active), and turns into an accessory app
//! (no Dock icon) only once the event loop runs, after that request. Its window
//! is unfocused, not focusable, undecorated, click-through, auxiliary (outside
//! Stage Manager), and ordered behind every other window at normal level, at
//! the spot the orchestrator found free of other apps' windows
//! (`ANI_TRACKB_POSITION`, logical points from the top-left of the main
//! screen). It is never raised.
//!
//! Every 50 ms the host prints its own state as one JSON line on stdout:
//! whether the app is active, whether its window is key or main, and whether
//! macOS considers any part of the window visible (`occlusionState`, which
//! WebKit's page visibility follows). The orchestrator fails the session on
//! any active, key or main sample, on an occluded sample during a capture, and
//! on a gap in the samples.
//!
//! `ANI_TRACKB_URL` names the page (default `http://127.0.0.1:4785/`). The web
//! view itself is Tauri's default: no preference, no private API, so what is
//! measured is what a Tauri app gets.

use std::time::Duration;

use tauri::{
    ActivationPolicy, AppHandle, LogicalPosition, LogicalSize, Manager, RunEvent, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};

/// The window's content size, logical points (the scenes are laid out for it).
const WIDTH: f64 = 480.0;
const HEIGHT: f64 = 40.0;
const LABEL: &str = "stage";
/// How often the host reports its own state.
const STATE_PERIOD: Duration = Duration::from_millis(50);
/// How long after Ready the window is ordered in (see the Ready handler).
const ORDER_DELAY: Duration = Duration::from_millis(300);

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
            // no zoom-in on ordering: the guard requires the frame it placed from the first check on
            (*ns_window).setAnimationBehavior(objc2_app_kit::NSWindowAnimationBehavior::None);
            (*ns_window).orderBack(None);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window.show();
}

/// Turns the prohibited app into an accessory now, on the main thread (Tauri's
/// own setter posts to the event loop, too late for the window ordered next).
#[cfg(target_os = "macos")]
fn become_accessory() {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};
    let mtm = MainThreadMarker::new().expect("Ready runs on the main thread");
    NSApplication::sharedApplication(mtm).setActivationPolicy(NSApplicationActivationPolicy::Accessory);
}

/// One sample of the host's own state as a JSON line (main thread only).
#[cfg(target_os = "macos")]
fn state_line(handle: &AppHandle, seq: u64) -> String {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSWindowOcclusionState};
    use std::time::{SystemTime, UNIX_EPOCH};
    let t = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0);
    let mtm = MainThreadMarker::new().expect("state is sampled on the main thread");
    let active = NSApplication::sharedApplication(mtm).isActive();
    let window = handle
        .get_webview_window(LABEL)
        .and_then(|w| w.ns_window().ok())
        .map(|w| w as *const objc2_app_kit::NSWindow);
    match window {
        // SAFETY: Tauri returns this window's live NSWindow; we are on the main thread.
        Some(w) => unsafe {
            let w = &*w;
            format!(
                "{{\"host\":{seq},\"t\":{t:.3},\"active\":{active},\"key\":{},\"main\":{},\"visible\":{},\"onScreen\":{}}}",
                w.isKeyWindow(),
                w.isMainWindow(),
                w.occlusionState().contains(NSWindowOcclusionState::Visible),
                w.isVisible(),
            )
        },
        None => format!("{{\"host\":{seq},\"t\":{t:.3},\"active\":{active},\"window\":null}}"),
    }
}

/// Samples the host's state on the main thread every STATE_PERIOD for the
/// life of the process.
#[cfg(target_os = "macos")]
fn report_state(handle: AppHandle) {
    std::thread::spawn(move || {
        let mut seq = 0u64;
        loop {
            std::thread::sleep(STATE_PERIOD);
            seq += 1;
            let h = handle.clone();
            let sampled = handle.run_on_main_thread(move || {
                use std::io::Write;
                let line = state_line(&h, seq);
                let mut out = std::io::stdout().lock();
                let _ = writeln!(out, "{line}");
                let _ = out.flush();
            });
            if sampled.is_err() {
                break;
            }
        }
    });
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
    // tao asks for activation when the app finishes launching: never ask it to
    // override the foreground app, and launch prohibited so the request is void
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(false);
    let app = builder
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(ActivationPolicy::Prohibited);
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
        // Ready follows tao's launch activation request: only now become an
        // accessory (a prohibited app's window stays off screen) and order the
        // window in (in setup it is undone by the builder's visibility)
        if let RunEvent::Ready = event {
            #[cfg(target_os = "macos")]
            {
                become_accessory();
                report_state(handle.clone());
            }
            // the window server applies the new policy asynchronously: order
            // the window in once it has (a prohibited app's window is ignored)
            let h = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(ORDER_DELAY);
                let w = h.clone();
                let _ = h.run_on_main_thread(move || {
                    if let Some(window) = w.get_webview_window(LABEL) {
                        order_back_quietly(&window);
                    }
                });
            });
        }
    });
}
