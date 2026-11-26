// Track B instrument: what macOS composites for one window, frame by frame.
//
//   frame_probe capture --pid P --title T --strip Y,H --seconds S --out FILE
//       Streams the window's horizontal strip [Y, Y+H) (points, from the top of
//       the window frame, title bar included) with ScreenCaptureKit at a 1/120 s
//       minimum frame interval and writes one JSON line per delivered frame:
//       display time (ns, mach host clock), status, the dark marker's left edge
//       (px from the strip's left, sub-pixel) and the strip's mean luminance.
//   frame_probe calibrate --hz N --seconds S --out FILE
//       Opens an AppKit window with a Core Animation layer moving at a requested
//       N Hz (CAFrameRateRange) and captures it the same way: the instrument's
//       own control. It must read about N presented updates per second.
//
// Prints "streaming" on stderr once the first frame arrives.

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
        let display = (info[.displayTime] as? UInt64) ?? 0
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
    let stream = SCStream(filter: filter, configuration: config, delegate: recorder)
    try stream.addStreamOutput(recorder, type: .screen, sampleHandlerQueue: DispatchQueue(label: "frames", qos: .userInteractive))
    try await stream.startCapture()
    try await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
    try await stream.stopCapture()
    recorder.close()
    FileHandle.standardError.write("frames \(recorder.delivered)\n".data(using: .utf8)!)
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

/// A small panel that never activates, never becomes key, ignores the mouse
/// and floats in the screen's bottom-left corner: visible to the compositor
/// without popping up over the user's work.
@MainActor
final class QuietPanel {
    static let size = NSSize(width: 480, height: 80)
    let panel: NSPanel
    let content = NSView()

    init(title: String) {
        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1200, height: 800)
        let frame = NSRect(x: visible.minX + 8, y: visible.minY + 8,
                           width: QuietPanel.size.width, height: QuietPanel.size.height)
        panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        panel.title = title
        panel.level = .floating
        panel.isFloatingPanel = true
        panel.becomesKeyOnlyIfNeeded = true
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = true
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        content.frame = NSRect(origin: .zero, size: QuietPanel.size)
        content.wantsLayer = true
        content.layer?.backgroundColor = NSColor.white.cgColor
        panel.contentView = content
        panel.orderFrontRegardless()
    }
}

/// The instrument's controls: a black bar crossing the panel, driven by a
/// Core Animation animation, a display link or a timer at a requested rate.
@MainActor
final class Calibration: NSObject {
    static let from: CGFloat = 20
    static let to: CGFloat = 420
    let quiet = QuietPanel(title: "Ani Track B calibration")
    let bar = CALayer()
    private var started = CACurrentMediaTime()
    private var seconds = 2.0
    private var link: CADisplayLink?
    private var timer: Timer?

    override init() {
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

func frontmost() -> String {
    guard let app = NSWorkspace.shared.frontmostApplication else { return "none" }
    return "\(app.localizedName ?? "?")#\(app.processIdentifier)"
}

// MARK: - main

let argv = Array(CommandLine.arguments.dropFirst())
guard let command = argv.first else { fail("usage: capture | calibrate") }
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
    let app = NSApplication.shared
    // background-only: no Dock icon, and the app can never become active
    app.setActivationPolicy(.prohibited)
    let before = frontmost()
    let calibration = MainActor.assumeIsolated { Calibration() }
    Task {
        do {
            try await Task.sleep(nanoseconds: 500_000_000)
            let window = try await findWindow(pid: ProcessInfo.processInfo.processIdentifier, title: "Ani Track B calibration")
            async let recording: Void = capture(window: window, stripY: QuietPanel.size.height / 2 - 10, stripH: 20,
                                                seconds: seconds + 1, path: path, scale: 2)
            try await Task.sleep(nanoseconds: 400_000_000)
            await MainActor.run { calibration.start(mode: mode, hz: hz, seconds: seconds) }
            try await recording
        } catch { fail("\(error)") }
        let after = await MainActor.run { frontmost() }
        FileHandle.standardError.write("frontmost before=\(before) after=\(after)\n".data(using: .utf8)!)
        exit(after == before ? 0 : 3)
    }
    app.run()

case "focus-watch":
    // Prints the frontmost app, then one JSON line per app activation until
    // stdin closes: a run's pop-up detector (any activation is a finding).
    let center = NSWorkspace.shared.notificationCenter
    print("{\"frontmost\":\"\(frontmost())\"}")
    fflush(stdout)
    center.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { note in
        let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
        print("{\"activated\":\"\(app?.localizedName ?? "?")#\(app?.processIdentifier ?? 0)\",\"t\":\(Date().timeIntervalSince1970)}")
        fflush(stdout)
    }
    DispatchQueue.global().async {
        while readLine() != nil {}
        exit(0)
    }
    RunLoop.main.run()

default:
    fail("unknown command \(command)")
}
