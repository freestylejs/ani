// Track B instrument: what macOS composites for one window, frame by frame.
//
//   frame_probe capture --pid P --title T --strip Y,H --seconds S --out FILE
//       Streams the window's horizontal strip [Y, Y+H) (points, from the top of
//       the window frame, title bar included) with ScreenCaptureKit at a 1/120 s
//       minimum frame interval and writes one JSON line per delivered frame:
//       display time (ns, mach host clock), status, the dark marker's left edge
//       (px from the strip's left, sub-pixel) and the strip's mean luminance.
//   frame_probe calibrate --hz N --seconds S --out FILE --at X,Y
//       Opens a quiet panel at X,Y (AppKit points, bottom-left origin) with a
//       bar moving from a display link at a requested N Hz and captures it the
//       same way: the instrument's own control.
//   frame_probe spot --size W,H
//       Prints a screen area no other app's window covers (JSON, AppKit and
//       top-left coordinates); exits 4 when there is none. The tools order
//       their windows behind every other window, so only such an area shows
//       them: they are never raised to obtain a measurement.
//   frame_probe display
//       Prints the main display's refresh capabilities and power state (JSON).
//   frame_probe focus-watch --owners A,B
//       Prints the frontmost app, then one JSON line per app activation and per
//       window of the named processes that sits above another app's window
//       (z-order guard), and a heartbeat every second with the number of
//       window-list samples taken, until stdin closes.
//
// capture prints "clock <mach ns> <unix ms> <± ns>" before the stream starts,
// then "streaming", and "clock-end <mach ns> <unix ms> <± ns>" after it stops,
// on stderr: each pairs one wall-time reading with the mach clock read just
// before and just after it (their midpoint, and half their distance).

import AppKit
import CoreMedia
import CoreVideo
import Foundation
import QuartzCore
import ScreenCaptureKit

// MARK: - arguments

struct Args {
    let values: [String: String]
    init(_ argv: [String]) {
        var v: [String: String] = [:]
        var i = 0
        while i < argv.count {
            if argv[i].hasPrefix("--"), i + 1 < argv.count {
                v[String(argv[i].dropFirst(2))] = argv[i + 1]
                i += 2
            } else { i += 1 }
        }
        values = v
    }
    func string(_ k: String) -> String {
        guard let s = values[k] else { fail("missing --\(k)") }
        return s
    }
    func double(_ k: String) -> Double {
        guard let d = Double(string(k)) else { fail("--\(k) is not a number") }
        return d
    }
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write("frame_probe: \(message)\n".data(using: .utf8)!)
    exit(2)
}

// MARK: - per-frame analysis

/// Locates the marker (dark on a light stage) in the strip's middle row and
/// measures the strip's mean luminance.
struct StripReader {
    static func read(_ buffer: CVPixelBuffer) -> (edge: Double?, luma: Double) {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        let width = CVPixelBufferGetWidth(buffer)
        let height = CVPixelBufferGetHeight(buffer)
        let rowBytes = CVPixelBufferGetBytesPerRow(buffer)
        guard let base = CVPixelBufferGetBaseAddress(buffer)?.assumingMemoryBound(to: UInt8.self) else {
            return (nil, 0)
        }
        func luma(_ x: Int, _ y: Int) -> Double {
            let p = base + y * rowBytes + x * 4 // BGRA
            return 0.0722 * Double(p[0]) + 0.7152 * Double(p[1]) + 0.2126 * Double(p[2])
        }
        let row = height / 2
        var edge: Double? = nil
        let threshold = 127.5
        var previous = luma(0, row)
        if previous >= threshold {
            for x in 1 ..< width {
                let current = luma(x, row)
                if current < threshold {
                    // linear interpolation of the crossing between x-1 and x
                    edge = Double(x - 1) + (previous - threshold) / (previous - current)
                    break
                }
                previous = current
            }
        }
        var sum = 0.0
        var count = 0
        for y in stride(from: 0, to: height, by: max(1, height / 4)) {
            for x in stride(from: 0, to: width, by: 4) {
                sum += luma(x, y)
                count += 1
            }
        }
        return (edge, count > 0 ? sum / Double(count) : 0)
    }
}

// MARK: - capture

final class Recorder: NSObject, SCStreamOutput, SCStreamDelegate {
    private let out: FileHandle
    private var started = false
    private let lock = NSLock()
    private var timebase = mach_timebase_info_data_t()
    private(set) var delivered = 0

    init(path: String) {
        FileManager.default.createFile(atPath: path, contents: nil)
        guard let h = FileHandle(forWritingAtPath: path) else { fail("cannot write \(path)") }
        out = h
        super.init()
        mach_timebase_info(&timebase)
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let info = attachments.first,
              let raw = info[.status] as? Int,
              let status = SCFrameStatus(rawValue: raw)
        else { return }
        guard let display = info[.displayTime] as? UInt64, display > 0 else {
            fail("missing display timestamp")
        }
        let ns = display * UInt64(timebase.numer) / UInt64(timebase.denom)
        var line = "{\"t\":\(ns),\"status\":\(status.rawValue)"
        if status == .complete, let buffer = sample.imageBuffer {
            let (edge, luma) = StripReader.read(buffer)
            line += ",\"x\":\(edge.map { String(format: "%.4f", $0) } ?? "null"),\"luma\":\(String(format: "%.3f", luma))"
            line += ",\"w\":\(CVPixelBufferGetWidth(buffer))"
        }
        line += "}\n"
        lock.lock()
        out.write(line.data(using: .utf8)!)
        delivered += 1
        if !started {
            started = true
            FileHandle.standardError.write("streaming\n".data(using: .utf8)!)
        }
        lock.unlock()
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        fail("stream stopped: \(error)")
    }

    func close() { try? out.close() }
}

func capture(window: SCWindow, stripY: Double, stripH: Double, seconds: Double, path: String, scale: Double) async throws {
    let filter = SCContentFilter(desktopIndependentWindow: window)
    let config = SCStreamConfiguration()
    let width = window.frame.width
    config.sourceRect = CGRect(x: 0, y: stripY, width: width, height: stripH)
    config.width = Int(width * scale)
    config.height = Int(stripH * scale)
    config.minimumFrameInterval = CMTime(value: 1, timescale: 120)
    config.queueDepth = 8
    config.pixelFormat = kCVPixelFormatType_32BGRA
    config.showsCursor = false
    config.scalesToFit = false
    let recorder = Recorder(path: path)
    // both clocks, so page wall time maps onto display time
    FileHandle.standardError.write("clock \(clockPair())\n".data(using: .utf8)!)
    let stream = SCStream(filter: filter, configuration: config, delegate: recorder)
    try stream.addStreamOutput(recorder, type: .screen, sampleHandlerQueue: DispatchQueue(label: "frames", qos: .userInteractive))
    try await stream.startCapture()
    try await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
    try await stream.stopCapture()
    recorder.close()
    FileHandle.standardError.write("clock-end \(clockPair())\nframes \(recorder.delivered)\n".data(using: .utf8)!)
}

/// One wall-time reading bracketed by two mach clock readings: "<mach ns at
/// the midpoint> <unix ms> <half the bracket, ns>".
func clockPair() -> String {
    var timebase = mach_timebase_info_data_t()
    mach_timebase_info(&timebase)
    let ns = { mach_absolute_time() * UInt64(timebase.numer) / UInt64(timebase.denom) }
    let before = ns()
    let unixMs = Date().timeIntervalSince1970 * 1000
    let after = ns()
    return "\(before + (after - before) / 2) \(String(format: "%.3f", unixMs)) \((after - before) / 2 + 1)"
}

func findWindow(pid: pid_t, title: String) async throws -> SCWindow {
    for _ in 0 ..< 50 {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        if let w = content.windows.first(where: {
            $0.owningApplication?.processID == pid && ($0.title ?? "") == title
        }) { return w }
        try await Task.sleep(nanoseconds: 100_000_000)
    }
    fail("no on-screen window '\(title)' of pid \(pid)")
}

// MARK: - calibration window

/// A non-activating, click-through panel at normal level, ordered behind
/// every other window at `origin` (a spot no other app's window covers).
@MainActor
final class QuietPanel {
    static let size = NSSize(width: 480, height: 40)
    let panel: NSPanel
    let content = NSView()

    init(title: String, origin: NSPoint) {
        let frame = NSRect(origin: origin, size: QuietPanel.size)
        panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        panel.title = title
        panel.level = .normal
        panel.isFloatingPanel = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = true
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        content.frame = NSRect(origin: .zero, size: QuietPanel.size)
        content.wantsLayer = true
        content.layer?.backgroundColor = NSColor.white.cgColor
        panel.contentView = content
        panel.orderBack(nil)
    }
}

/// Windows as the window server lists them, front to back.
struct ScreenWindow {
    let pid: pid_t
    let owner: String
    let layer: Int
    /// AppKit coordinates (bottom-left origin of the main screen).
    let frame: NSRect

    static func onScreen() -> [ScreenWindow] {
        let height = NSScreen.screens.first?.frame.height ?? 0
        let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[String: Any]]) ?? []
        return info.compactMap { w in
            guard let b = w[kCGWindowBounds as String] as? [String: CGFloat],
                  let pid = w[kCGWindowOwnerPID as String] as? Int,
                  (w[kCGWindowAlpha as String] as? Double ?? 1) > 0
            else { return nil }
            let cg = CGRect(x: b["X"] ?? 0, y: b["Y"] ?? 0, width: b["Width"] ?? 0, height: b["Height"] ?? 0)
            return ScreenWindow(pid: pid_t(pid), owner: w[kCGWindowOwnerName as String] as? String ?? "?",
                                layer: w[kCGWindowLayer as String] as? Int ?? 0,
                                frame: NSRect(x: cg.minX, y: height - cg.maxY, width: cg.width, height: cg.height))
        }
    }
}

/// The first area of `size`, scanning from the bottom-left, that no other
/// app's window below the system layers (Dock, menu bar: layer 20 and up)
/// covers; the menu bar strip is excluded.
func freeSpot(size: NSSize, excluding owners: Set<String>) -> NSRect? {
    guard let screen = NSScreen.screens.first else { return nil }
    let others = ScreenWindow.onScreen().filter { $0.layer < 20 && !owners.contains($0.owner) }
    let top = screen.visibleFrame.maxY
    var y: CGFloat = 4
    while y + size.height <= top {
        var x: CGFloat = 4
        while x + size.width <= screen.frame.maxX - 4 {
            let rect = NSRect(origin: NSPoint(x: x, y: y), size: size)
            if !others.contains(where: { $0.frame.intersects(rect) }) { return rect }
            x += 8
        }
        y += 4
    }
    return nil
}

/// The instrument's controls: a black bar crossing the panel, driven by a
/// Core Animation animation, a display link or a timer at a requested rate.
@MainActor
final class Calibration: NSObject {
    static let from: CGFloat = 20
    static let to: CGFloat = 420
    let quiet: QuietPanel
    let bar = CALayer()
    private var started = CACurrentMediaTime()
    private var seconds = 2.0
    private var link: CADisplayLink?
    private var timer: Timer?

    init(origin: NSPoint) {
        quiet = QuietPanel(title: "Ani Track B calibration", origin: origin)
        super.init()
        bar.backgroundColor = NSColor.black.cgColor
        bar.anchorPoint = .zero
        bar.frame = CGRect(x: Calibration.from, y: 0, width: 16, height: QuietPanel.size.height)
        bar.actions = ["position": NSNull(), "bounds": NSNull()]
        quiet.content.layer?.addSublayer(bar)
    }

    private func place(_ now: CFTimeInterval) {
        let p = min(1, max(0, (now - started) / seconds))
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        bar.position.x = Calibration.from + (Calibration.to - Calibration.from) * CGFloat(p)
        CATransaction.commit()
        if p >= 1 { link?.invalidate(); timer?.invalidate() }
    }

    @objc func tick(_ link: CADisplayLink) { place(CACurrentMediaTime()) }

    func start(mode: String, hz: Float, seconds: Double) {
        self.seconds = seconds
        started = CACurrentMediaTime()
        switch mode {
        case "animation":
            let move = CABasicAnimation(keyPath: "position.x")
            move.fromValue = Calibration.from
            move.toValue = Calibration.to
            move.duration = seconds
            move.timingFunction = CAMediaTimingFunction(name: .linear)
            move.preferredFrameRateRange = CAFrameRateRange(minimum: hz, maximum: hz, preferred: hz)
            move.fillMode = .forwards
            move.isRemovedOnCompletion = false
            bar.add(move, forKey: "move")
        case "link":
            let l = quiet.content.displayLink(target: self, selector: #selector(tick(_:)))
            l.preferredFrameRateRange = CAFrameRateRange(minimum: hz, maximum: hz, preferred: hz)
            l.add(to: .main, forMode: .common)
            link = l
        case "timer":
            let t = Timer(timeInterval: 1 / Double(hz), repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.place(CACurrentMediaTime()) }
            }
            RunLoop.main.add(t, forMode: .common)
            timer = t
        default:
            fail("unknown --mode \(mode)")
        }
    }
}

/// The calibration panel's own state, sampled every 50 ms while it runs: a
/// prohibited app is never active and a non-activating panel never key, and
/// the panel must stay visible to the window server's occlusion test.
@MainActor
final class SelfCheck {
    private(set) var samples = 0, active = 0, key = 0, main = 0, occluded = 0
    private var timer: Timer?

    func start(_ panel: NSPanel) {
        let t = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.samples += 1
                if NSApp.isActive { self.active += 1 }
                if panel.isKeyWindow { self.key += 1 }
                if panel.isMainWindow { self.main += 1 }
                if !panel.occlusionState.contains(.visible) { self.occluded += 1 }
            }
        }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    func stop() -> String {
        timer?.invalidate()
        return "self samples=\(samples) active=\(active) key=\(key) main=\(main) occluded=\(occluded)"
    }

    var clean: Bool { samples > 0 && active == 0 && key == 0 && main == 0 && occluded == 0 }
}

func frontmost() -> String {
    guard let app = NSWorkspace.shared.frontmostApplication else { return "none" }
    return "\(app.localizedName ?? "?")#\(app.processIdentifier)"
}

// MARK: - main

let argv = Array(CommandLine.arguments.dropFirst())
guard let command = argv.first else { fail("usage: capture | calibrate | spot | display | focus-watch") }
let args = Args(Array(argv.dropFirst()))

switch command {
case "capture":
    let pid = pid_t(args.double("pid"))
    let title = args.string("title")
    let strip = args.string("strip").split(separator: ",").compactMap { Double($0) }
    guard strip.count == 2 else { fail("--strip Y,H") }
    let seconds = args.double("seconds")
    let path = args.string("out")
    let scale = Double(args.values["scale"] ?? "2") ?? 2
    // a window-server connection, background-only: never activated, no Dock icon
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    Task {
        do {
            let window = try await findWindow(pid: pid, title: title)
            try await capture(window: window, stripY: strip[0], stripH: strip[1], seconds: seconds, path: path, scale: scale)
        } catch { fail("\(error)") }
        exit(0)
    }
    app.run()

case "calibrate":
    let hz = Float(args.double("hz"))
    let seconds = args.double("seconds")
    let path = args.string("out")
    let mode = args.values["mode"] ?? "link"
    let at = args.string("at").split(separator: ",").compactMap { Double($0) }
    guard at.count == 2 else { fail("--at X,Y") }
    let app = NSApplication.shared
    // background-only: no Dock icon, and the app can never become active
    app.setActivationPolicy(.prohibited)
    let before = frontmost()
    let calibration = MainActor.assumeIsolated { Calibration(origin: NSPoint(x: at[0], y: at[1])) }
    let check = MainActor.assumeIsolated { SelfCheck() }
    Task {
        do {
            try await Task.sleep(nanoseconds: 500_000_000)
            await MainActor.run { check.start(calibration.quiet.panel) }
            let window = try await findWindow(pid: ProcessInfo.processInfo.processIdentifier, title: "Ani Track B calibration")
            async let recording: Void = capture(window: window, stripY: QuietPanel.size.height / 2 - 10, stripH: 20,
                                                seconds: seconds + 1, path: path, scale: 2)
            try await Task.sleep(nanoseconds: 400_000_000)
            await MainActor.run { calibration.start(mode: mode, hz: hz, seconds: seconds) }
            try await recording
        } catch { fail("\(error)") }
        let after = await MainActor.run { frontmost() }
        let (summary, clean) = await MainActor.run { (check.stop(), check.clean) }
        FileHandle.standardError.write("frontmost before=\(before) after=\(after)\n\(summary)\n".data(using: .utf8)!)
        exit(after != before ? 3 : clean ? 0 : 5)
    }
    app.run()

case "focus-watch":
    // Prints the frontmost app, then one JSON line per app activation and per
    // z-order violation until stdin closes: the run's pop-up detector.
    let owners = Set((args.values["owners"] ?? "").split(separator: ",").map(String.init))
    let center = NSWorkspace.shared.notificationCenter
    func emit(_ event: [String: Any]) {
        let data = try! JSONSerialization.data(withJSONObject: event)
        print(String(decoding: data, as: UTF8.self))
        fflush(stdout)
    }
    center.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { note in
        let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
        emit(["activated": "\(app?.localizedName ?? "?")#\(app?.processIdentifier ?? 0)", "t": Date().timeIntervalSince1970])
    }
    // z-order guard, every 100 ms: one of our windows must never be above a
    // window of another app that it overlaps, nor above the normal level
    var reported = Set<String>()
    var seen = Set<String>()
    var samples = 0
    let guardTimer = Timer(timeInterval: 0.1, repeats: true) { _ in
        samples += 1
        let windows = ScreenWindow.onScreen()
        for (i, ours) in windows.enumerated() where owners.contains(ours.owner) {
            let id = "\(ours.owner)#\(ours.pid)"
            if !seen.contains(id) {
                seen.insert(id)
                emit(["window": id, "layer": ours.layer,
                      "frame": [ours.frame.minX, ours.frame.minY, ours.frame.width, ours.frame.height],
                      "t": Date().timeIntervalSince1970])
            }
            if ours.layer != 0, reported.insert("\(id) layer").inserted {
                emit(["violation": "level", "window": id, "layer": ours.layer, "t": Date().timeIntervalSince1970])
            }
            for below in windows[(i + 1)...] where !owners.contains(below.owner) && below.layer == 0
                && below.frame.intersects(ours.frame) {
                if reported.insert("\(id) over \(below.owner)#\(below.pid)").inserted {
                    emit(["violation": "above", "window": id, "covers": "\(below.owner)#\(below.pid)",
                          "t": Date().timeIntervalSince1970])
                }
            }
        }
    }
    RunLoop.main.add(guardTimer, forMode: .common)
    // a heartbeat: the guard is alive and how many samples it has taken
    var beats = 0
    let heartbeat = Timer(timeInterval: 1, repeats: true) { _ in
        beats += 1
        emit(["heartbeat": beats, "samples": samples, "frontmost": frontmost(), "t": Date().timeIntervalSince1970])
    }
    RunLoop.main.add(heartbeat, forMode: .common)
    // Register before announcing readiness; the orchestrator waits for this.
    emit(["frontmost": frontmost()])
    DispatchQueue.global().async {
        while readLine() != nil {}
        exit(0)
    }
    RunLoop.main.run()

case "spot":
    let size = args.string("size").split(separator: ",").compactMap { Double($0) }
    guard size.count == 2 else { fail("--size W,H") }
    let owners: Set<String> = ["frame_probe", "ani-track-b-host"]
    guard let rect = freeSpot(size: NSSize(width: size[0], height: size[1]), excluding: owners),
          let screen = NSScreen.screens.first
    else {
        FileHandle.standardError.write("frame_probe: no screen area free of other windows\n".data(using: .utf8)!)
        exit(4)
    }
    print("{\"x\":\(rect.minX),\"y\":\(rect.minY),\"top\":\(screen.frame.height - rect.maxY),\"w\":\(rect.width),\"h\":\(rect.height)}")

case "display":
    guard let screen = NSScreen.screens.first else { fail("no screen") }
    let mode = CGDisplayCopyDisplayMode(CGMainDisplayID())
    let event: [String: Any] = [
        "maximumFramesPerSecond": screen.maximumFramesPerSecond,
        "minimumRefreshInterval": screen.minimumRefreshInterval,
        "maximumRefreshInterval": screen.maximumRefreshInterval,
        "displayUpdateGranularity": screen.displayUpdateGranularity,
        "modeRefreshRate": mode?.refreshRate ?? 0,
        "backingScaleFactor": screen.backingScaleFactor,
        "lowPowerMode": ProcessInfo.processInfo.isLowPowerModeEnabled,
        "thermalState": ProcessInfo.processInfo.thermalState.rawValue,
    ]
    print(String(decoding: try! JSONSerialization.data(withJSONObject: event, options: [.sortedKeys]), as: UTF8.self))

default:
    fail("unknown command \(command)")
}
