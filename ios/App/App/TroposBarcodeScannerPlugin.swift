import AVFoundation
import Capacitor
import Foundation
import UIKit
import Vision
#if canImport(VisionKit)
import VisionKit
#endif

/// Native iOS barcode scanning backed by Apple VisionKit (`DataScannerViewController`
/// on iOS 16+ Neural Engine hardware) and Vision (`VNDetectBarcodesRequest` for
/// library photos on iOS 15.4+).
///
/// Keeps the iPhone off the 425 kB JavaScript `@zxing/browser` decoder and gives
/// live 60 fps hardware recognition with pinch-to-zoom, live highlighting and a
/// torch toggle. Older devices, iOS Simulator and web builds fall back to the
/// existing web scanner automatically (`isSupported` returns `false`).
///
/// `src/lib/nativeBarcodeScanner.ts` is the other side; registered by
/// `TroposBridgeViewController`.
@objc(TroposBarcodeScannerPlugin)
final class TroposBarcodeScannerPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TroposBarcodeScannerPlugin"
    let jsName = "TroposBarcodeScanner"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "detectInImage", returnType: CAPPluginReturnPromise)
    ]

    private static let foodSymbologies: [VNBarcodeSymbology] = [
        .ean13,
        .ean8,
        .upce,
        .code128,
        .code39,
        .itf14,
        .qr
    ]

    /// Holds the active presenter while a live scan sheet is on screen so its
    /// delegate stays alive until dismissal. Main-actor owned.
    private var activeSession: AnyObject?

    /// Reports whether hardware live scanning (`DataScannerViewController`) and
    /// still-image barcode detection (`VNDetectBarcodesRequest`) are available.
    @objc func isSupported(_ call: CAPPluginCall) {
        Task { @MainActor in
            var liveSupported = false
            #if canImport(VisionKit)
            if #available(iOS 16.0, *) {
                liveSupported = DataScannerViewController.isSupported
            }
            #endif
            call.resolve([
                "supported": liveSupported,
                "imageDetectionSupported": true
            ])
        }
    }

    /// Presents Apple's live VisionKit barcode scanner and resolves with one of:
    /// - `{ status: "scanned", barcode: String, symbology: String }` (a
    ///   number typed with Type the number has the symbology `"typed"`)
    /// - `{ status: "switch", mode: "food" | "label" }`: the person chose
    ///   another of the scanner's modes (`modes`, below)
    /// - `{ status: "cancelled" }`
    /// - `{ status: "denied" }`
    /// - `{ status: "unsupported" }`
    /// - `{ status: "unavailable", reason: String }`
    ///
    /// `modes` lists the scanner's modes, in order, when the account has
    /// more than Barcode (`["food", "barcode", "label"]` for Pro): the screen
    /// shows them as the switch the app's own camera has, so Apple's screen
    /// reads as that camera's Barcode mode. Without it, Barcode is all there
    /// is and no switch shows.
    @objc func scan(_ call: CAPPluginCall) {
        let modes = (call.getArray("modes", String.self) ?? [])
            .filter { ScanModeSwitch.knownModes.contains($0) }
        #if canImport(VisionKit)
        if #available(iOS 16.0, *) {
            Task { @MainActor in
                await self.runVisionKitScan(call, modes: modes)
            }
            return
        }
        #endif
        call.resolve(["status": "unsupported"])
    }

    /// Decodes the first food barcode in a base64-encoded image using Apple Vision.
    /// Resolves `{ barcode: String | null }`.
    @objc func detectInImage(_ call: CAPPluginCall) {
        guard let raw = call.getString("base64"), !raw.isEmpty else {
            call.resolve(["barcode": NSNull()])
            return
        }
        let cleaned: String
        if let commaIndex = raw.firstIndex(of: ",") {
            cleaned = String(raw[raw.index(after: commaIndex)...])
        } else {
            cleaned = raw
        }

        DispatchQueue.global(qos: .userInitiated).async {
            guard
                let data = Data(base64Encoded: cleaned, options: .ignoreUnknownCharacters),
                let image = UIImage(data: data),
                let cgImage = image.cgImage
            else {
                call.resolve(["barcode": NSNull()])
                return
            }

            let request = VNDetectBarcodesRequest()
            request.symbologies = Self.foodSymbologies
            let handler = VNImageRequestHandler(
                cgImage: cgImage,
                orientation: Self.cgOrientation(from: image.imageOrientation),
                options: [:]
            )
            do {
                try handler.perform([request])
                let payload = request.results?
                    .compactMap { $0.payloadStringValue?.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .first { !$0.isEmpty }
                if let payload {
                    call.resolve(["barcode": payload])
                } else {
                    call.resolve(["barcode": NSNull()])
                }
            } catch {
                call.resolve(["barcode": NSNull()])
            }
        }
    }

    #if canImport(VisionKit)
    @available(iOS 16.0, *)
    @MainActor
    private func runVisionKitScan(_ call: CAPPluginCall, modes: [String]) async {
        guard DataScannerViewController.isSupported else {
            call.resolve(["status": "unsupported"])
            return
        }

        let authStatus = AVCaptureDevice.authorizationStatus(for: .video)
        switch authStatus {
        case .denied, .restricted:
            call.resolve(["status": "denied"])
            return
        case .notDetermined:
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            if !granted {
                call.resolve(["status": "denied"])
                return
            }
        case .authorized:
            break
        @unknown default:
            call.resolve(["status": "unavailable", "reason": "unknown-authorization"])
            return
        }

        guard DataScannerViewController.isAvailable else {
            call.resolve(["status": "unavailable", "reason": "scanner-unavailable"])
            return
        }

        guard let host = self.bridge?.viewController else {
            call.resolve(["status": "unavailable", "reason": "no-view-controller"])
            return
        }

        // Cancel any previous in-flight session, and present the new one only
        // once the old sheet has gone: UIKit refuses a presentation while
        // another is being dismissed, and a refused one never calls back, so
        // the call would never be answered.
        if let previous = self.activeSession as? VisionKitBarcodeSession {
            self.activeSession = nil
            await previous.forceCancel()
        }

        let session = VisionKitBarcodeSession(
            symbologies: Self.foodSymbologies,
            modes: modes,
            onFinish: { [weak self] payload in
                self?.activeSession = nil
                call.resolve(payload)
            }
        )
        self.activeSession = session
        session.present(from: host)
    }
    #endif

    private static func cgOrientation(from orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch orientation {
        case .up: return .up
        case .down: return .down
        case .left: return .left
        case .right: return .right
        case .upMirrored: return .upMirrored
        case .downMirrored: return .downMirrored
        case .leftMirrored: return .leftMirrored
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }
}

/// The modes of the app's camera, as `FoodCameraModal`'s `MODE_TABS` names
/// them: the switch on Apple's screen says the same three words.
private enum ScanModeSwitch {
    static let knownModes: Set<String> = ["food", "barcode", "label"]

    static func label(for mode: String) -> String {
        switch mode {
        case "food": return "Meal"
        case "label": return "Label"
        default: return "Barcode"
        }
    }
}

/// A barcode number typed by hand, read by the rules of
/// `src/lib/barcodeNumber.ts` (`readTypedBarcode`): change one, change the
/// other. Its test vectors: 4006381333931, 5000159484695 (EAN-13),
/// 10012345678902 (GTIN-14), 73513537 (EAN-8) and 04252614 (a UPC-E) are
/// taken as typed; 036000291452 (UPC-A) is taken as 0036000291452;
/// 4006381333932, 036000291453, 73513538 and 04252615 fail the check.
private enum TypedBarcode {
    enum Problem: Error {
        case empty
        case length
        case check

        /// The words `TYPED_BARCODE_PROBLEM_COPY` gives each problem.
        var message: String {
            switch self {
            case .empty: return "Type the numbers under the barcode."
            case .length: return "A barcode number has 8, 12, 13 or 14 digits."
            case .check: return "That number doesn’t match a barcode. Check the digits."
            }
        }
    }

    static func read(_ input: String) -> Result<String, Problem> {
        let digits = String(input.filter { !$0.isWhitespace && $0 != "-" })
        if digits.isEmpty { return .failure(.empty) }
        let isAllDigits = digits.allSatisfy { $0.isASCII && $0.isNumber }
        guard isAllDigits, [8, 12, 13, 14].contains(digits.count) else {
            return .failure(.length)
        }
        if digits.count == 8 {
            let upcA = expandUpcE(digits)
            let valid = hasValidCheckDigit(digits) || (upcA.map(hasValidCheckDigit) ?? false)
            return valid ? .success(digits) : .failure(.check)
        }
        guard hasValidCheckDigit(digits) else { return .failure(.check) }
        return .success(digits.count == 12 ? "0" + digits : digits)
    }

    /// From the right, the digits before the check digit weigh 3, 1, 3, 1…
    /// and the check digit brings the sum to a multiple of ten.
    static func hasValidCheckDigit(_ digits: String) -> Bool {
        let values = digits.compactMap { $0.wholeNumberValue }
        guard values.count == digits.count, values.count >= 2, let check = values.last else {
            return false
        }
        var sum = 0
        for (offset, value) in values.dropLast().reversed().enumerated() {
            sum += value * (offset % 2 == 0 ? 3 : 1)
        }
        return (10 - sum % 10) % 10 == check
    }

    /// A UPC-E's eight digits as the twelve of the UPC-A it shortens.
    static func expandUpcE(_ digits: String) -> String? {
        let d = Array(digits)
        guard d.count == 8, d[0] == "0" || d[0] == "1" else { return nil }
        let (d1, d2, d3, d4, d5, d6) = (d[1], d[2], d[3], d[4], d[5], d[6])
        let middle: [Character]
        switch d6 {
        case "0", "1", "2": middle = [d1, d2, d6, "0", "0", "0", "0", d3, d4, d5]
        case "3": middle = [d1, d2, d3, "0", "0", "0", "0", "0", d4, d5]
        case "4": middle = [d1, d2, d3, d4, "0", "0", "0", "0", "0", d5]
        default: middle = [d1, d2, d3, d4, d5, "0", "0", "0", "0", d6]
        }
        return String([d[0]] + middle + [d[7]])
    }
}

#if canImport(VisionKit)
/// Apple's live scanner inside the screen the reference food apps draw
/// around theirs: a box to line the barcode up in (the scanner reads only
/// there), the one line of instruction under it, and at the foot the
/// camera's mode switch (Pro) over Type the number.
@available(iOS 16.0, *)
@MainActor
private final class BarcodeScannerScreen: UIViewController {
    let scanner: DataScannerViewController
    private let modes: [String]
    var onTypeNumber: (() -> Void)?
    var onSwitchMode: ((String) -> Void)?

    private let overlay = UIView()
    private let dimLayer = CAShapeLayer()
    private let cornersLayer = CAShapeLayer()
    private let hint = UILabel()
    private let hintBackground = UIView()
    private var hintTop: NSLayoutConstraint?
    private let controls = UIStackView()

    init(scanner: DataScannerViewController, modes: [String]) {
        self.scanner = scanner
        self.modes = modes
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        addChild(scanner)
        scanner.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scanner.view)
        NSLayoutConstraint.activate([
            scanner.view.topAnchor.constraint(equalTo: view.topAnchor),
            scanner.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            scanner.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scanner.view.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
        scanner.didMove(toParent: self)

        // The box and the dimming around it pass every touch to the
        // scanner (pinch to zoom, tap a code).
        overlay.isUserInteractionEnabled = false
        overlay.frame = view.bounds
        overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        dimLayer.fillRule = .evenOdd
        dimLayer.fillColor = UIColor.black.withAlphaComponent(0.35).cgColor
        cornersLayer.fillColor = nil
        cornersLayer.strokeColor = UIColor.white.withAlphaComponent(0.9).cgColor
        cornersLayer.lineWidth = 3
        cornersLayer.lineCap = .round
        overlay.layer.addSublayer(dimLayer)
        overlay.layer.addSublayer(cornersLayer)
        view.addSubview(overlay)

        hintBackground.backgroundColor = UIColor.black.withAlphaComponent(0.6)
        hintBackground.layer.cornerRadius = 16
        hintBackground.layer.cornerCurve = .continuous
        hintBackground.isUserInteractionEnabled = false
        hintBackground.translatesAutoresizingMaskIntoConstraints = false
        hint.text = "Line up the barcode in the box"
        hint.textColor = .white
        hint.textAlignment = .center
        hint.numberOfLines = 0
        hint.font = UIFontMetrics(forTextStyle: .subheadline)
            .scaledFont(for: .systemFont(ofSize: 15, weight: .medium))
        hint.adjustsFontForContentSizeCategory = true
        hint.translatesAutoresizingMaskIntoConstraints = false
        hintBackground.addSubview(hint)
        view.addSubview(hintBackground)
        let hintTop = hintBackground.topAnchor.constraint(equalTo: view.topAnchor)
        self.hintTop = hintTop
        NSLayoutConstraint.activate([
            hint.topAnchor.constraint(equalTo: hintBackground.topAnchor, constant: 6),
            hint.bottomAnchor.constraint(equalTo: hintBackground.bottomAnchor, constant: -6),
            hint.leadingAnchor.constraint(equalTo: hintBackground.leadingAnchor, constant: 14),
            hint.trailingAnchor.constraint(equalTo: hintBackground.trailingAnchor, constant: -14),
            hintBackground.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            hintBackground.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -48),
            hintTop
        ])

        controls.axis = .vertical
        controls.alignment = .center
        controls.spacing = 16
        controls.translatesAutoresizingMaskIntoConstraints = false
        if modes.count > 1, let barcodeIndex = modes.firstIndex(of: "barcode") {
            controls.addArrangedSubview(makeModeSwitch(selected: barcodeIndex))
        }
        controls.addArrangedSubview(makeTypeNumberButton())
        view.addSubview(controls)
        NSLayoutConstraint.activate([
            controls.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            controls.leadingAnchor.constraint(greaterThanOrEqualTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            controls.trailingAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            controls.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24)
        ])
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let bounds = view.bounds
        guard bounds.width > 0, bounds.height > 0 else { return }

        // The web reader's frame: 78% of the width up to 360 pt, 4 : 2.3,
        // centred between the title bar and the controls (less the hint).
        let width = min(bounds.width * 0.78, 360)
        let height = (width * 0.575).rounded()
        let hintRoom = hintBackground.bounds.height + 16
        let top = view.safeAreaInsets.top
        let bottom = max(top + height + hintRoom, controls.frame.minY - 24)
        let centerY = (top + bottom - hintRoom) / 2
        let box = CGRect(
            x: ((bounds.width - width) / 2).rounded(),
            y: (centerY - height / 2).rounded(),
            width: width,
            height: height
        )

        let dim = UIBezierPath(rect: bounds)
        dim.append(UIBezierPath(roundedRect: box, cornerRadius: 16))
        // Placed, not animated: a rotation or a text-size change moves the
        // box at once.
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        dimLayer.frame = bounds
        dimLayer.path = dim.cgPath
        cornersLayer.frame = bounds
        cornersLayer.path = Self.cornersPath(for: box, length: 26, radius: 14).cgPath
        CATransaction.commit()

        if let hintTop, hintTop.constant != box.maxY + 16 {
            hintTop.constant = box.maxY + 16
        }

        // Read only what is in the box, with a little give at its edges:
        // a shelf of products holds more than one barcode.
        let region = box.insetBy(dx: -16, dy: -16).intersection(scanner.view.bounds)
        if !region.isNull, !region.isEmpty, scanner.regionOfInterest != region {
            scanner.regionOfInterest = region
        }
    }

    private func makeModeSwitch(selected: Int) -> UISegmentedControl {
        let control = UISegmentedControl(items: modes.map(ScanModeSwitch.label(for:)))
        control.selectedSegmentIndex = selected
        control.selectedSegmentTintColor = .white
        control.backgroundColor = UIColor.white.withAlphaComponent(0.12)
        let font = UIFontMetrics(forTextStyle: .subheadline)
            .scaledFont(for: .systemFont(ofSize: 15, weight: .medium))
        let selectedFont = UIFontMetrics(forTextStyle: .subheadline)
            .scaledFont(for: .systemFont(ofSize: 15, weight: .semibold))
        control.setTitleTextAttributes(
            [.foregroundColor: UIColor.white.withAlphaComponent(0.85), .font: font],
            for: .normal
        )
        control.setTitleTextAttributes(
            [.foregroundColor: UIColor.black, .font: selectedFont],
            for: .selected
        )
        control.accessibilityLabel = "Scan mode"
        control.addTarget(self, action: #selector(modeChanged(_:)), for: .valueChanged)
        control.translatesAutoresizingMaskIntoConstraints = false
        let width = control.widthAnchor.constraint(equalToConstant: CGFloat(modes.count) * 96)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            width,
            control.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        ])
        return control
    }

    private func makeTypeNumberButton() -> UIButton {
        var config = UIButton.Configuration.filled()
        config.title = "Type the number"
        config.image = UIImage(systemName: "keyboard")
        config.imagePadding = 8
        config.cornerStyle = .capsule
        config.baseBackgroundColor = UIColor.white.withAlphaComponent(0.16)
        config.baseForegroundColor = .white
        config.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 20, bottom: 12, trailing: 20)
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var outgoing = incoming
            outgoing.font = UIFontMetrics(forTextStyle: .body)
                .scaledFont(for: .systemFont(ofSize: 16, weight: .semibold))
            return outgoing
        }
        let button = UIButton(configuration: config)
        button.accessibilityHint = "Look up a product by the number under its barcode"
        button.addTarget(self, action: #selector(typeNumberTapped), for: .touchUpInside)
        button.translatesAutoresizingMaskIntoConstraints = false
        button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        return button
    }

    @objc private func modeChanged(_ control: UISegmentedControl) {
        let index = control.selectedSegmentIndex
        guard modes.indices.contains(index) else { return }
        let mode = modes[index]
        guard mode != "barcode" else { return }
        UISelectionFeedbackGenerator().selectionChanged()
        onSwitchMode?(mode)
    }

    @objc private func typeNumberTapped() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        onTypeNumber?()
    }

    /// Four rounded corners of `box`, each `length` along both sides.
    private static func cornersPath(for box: CGRect, length: CGFloat, radius: CGFloat) -> UIBezierPath {
        let path = UIBezierPath()
        let (minX, minY, maxX, maxY) = (box.minX, box.minY, box.maxX, box.maxY)
        path.move(to: CGPoint(x: minX, y: minY + length))
        path.addLine(to: CGPoint(x: minX, y: minY + radius))
        path.addArc(withCenter: CGPoint(x: minX + radius, y: minY + radius), radius: radius,
                    startAngle: .pi, endAngle: 1.5 * .pi, clockwise: true)
        path.addLine(to: CGPoint(x: minX + length, y: minY))
        path.move(to: CGPoint(x: maxX - length, y: minY))
        path.addLine(to: CGPoint(x: maxX - radius, y: minY))
        path.addArc(withCenter: CGPoint(x: maxX - radius, y: minY + radius), radius: radius,
                    startAngle: 1.5 * .pi, endAngle: 2 * .pi, clockwise: true)
        path.addLine(to: CGPoint(x: maxX, y: minY + length))
        path.move(to: CGPoint(x: maxX, y: maxY - length))
        path.addLine(to: CGPoint(x: maxX, y: maxY - radius))
        path.addArc(withCenter: CGPoint(x: maxX - radius, y: maxY - radius), radius: radius,
                    startAngle: 0, endAngle: 0.5 * .pi, clockwise: true)
        path.addLine(to: CGPoint(x: maxX - length, y: maxY))
        path.move(to: CGPoint(x: minX + length, y: maxY))
        path.addLine(to: CGPoint(x: minX + radius, y: maxY))
        path.addArc(withCenter: CGPoint(x: minX + radius, y: maxY - radius), radius: radius,
                    startAngle: 0.5 * .pi, endAngle: .pi, clockwise: true)
        path.addLine(to: CGPoint(x: minX, y: maxY - length))
        return path
    }
}

@available(iOS 16.0, *)
@MainActor
private final class VisionKitBarcodeSession: NSObject, DataScannerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private let symbologies: [VNBarcodeSymbology]
    private let modes: [String]
    private var onFinish: (([String: Any]) -> Void)?
    private weak var navController: UINavigationController?
    private weak var screen: BarcodeScannerScreen?
    private weak var scanner: DataScannerViewController?
    private var torchButton: UIBarButtonItem?
    private var torchOn = false
    private var finished = false
    /// Type the number's box is up: the camera is paused under it and a
    /// code that comes into view meanwhile is not taken.
    private var enteringNumber = false

    init(symbologies: [VNBarcodeSymbology], modes: [String], onFinish: @escaping ([String: Any]) -> Void) {
        self.symbologies = symbologies
        self.modes = modes
        self.onFinish = onFinish
    }

    func present(from host: UIViewController) {
        let dataTypes: Set<DataScannerViewController.RecognizedDataType> = [
            .barcode(symbologies: symbologies)
        ]
        let scannerVC = DataScannerViewController(
            recognizedDataTypes: dataTypes,
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: true,
            isHighlightingEnabled: true
        )
        scannerVC.delegate = self

        let screenVC = BarcodeScannerScreen(scanner: scannerVC, modes: modes)
        screenVC.title = "Scan barcode"
        screenVC.onTypeNumber = { [weak self] in
            self?.presentNumberEntry(text: nil, problem: nil)
        }
        screenVC.onSwitchMode = { [weak self] mode in
            self?.finish(with: ["status": "switch", "mode": mode])
        }

        let closeItem = UIBarButtonItem(
            barButtonSystemItem: .close,
            target: self,
            action: #selector(handleCancel)
        )
        closeItem.accessibilityLabel = "Close"
        screenVC.navigationItem.leftBarButtonItem = closeItem

        if Self.cameraHasTorch {
            let torchItem = UIBarButtonItem(
                image: UIImage(systemName: "bolt.slash.fill"),
                style: .plain,
                target: self,
                action: #selector(handleToggleTorch)
            )
            torchItem.tintColor = .white
            torchItem.accessibilityLabel = "Turn flashlight on"
            screenVC.navigationItem.rightBarButtonItem = torchItem
            self.torchButton = torchItem
        }

        let nav = UINavigationController(rootViewController: screenVC)
        nav.modalPresentationStyle = .fullScreen
        nav.presentationController?.delegate = self

        let appearance = UINavigationBarAppearance()
        appearance.configureWithTransparentBackground()
        appearance.titleTextAttributes = [.foregroundColor: UIColor.white]
        nav.navigationBar.standardAppearance = appearance
        nav.navigationBar.scrollEdgeAppearance = appearance
        nav.navigationBar.tintColor = .white

        self.scanner = scannerVC
        self.screen = screenVC
        self.navController = nav

        var presenter = host
        while let presented = presenter.presentedViewController, !presented.isBeingDismissed {
            presenter = presented
        }

        presenter.present(nav, animated: true) { [weak self, weak scannerVC] in
            guard let self, let scannerVC, !self.finished else { return }
            do {
                try scannerVC.startScanning()
            } catch {
                self.finish(with: [
                    "status": "unavailable",
                    "reason": error.localizedDescription
                ])
            }
        }

        // A presentation UIKit refused (another one still on its way in or
        // out) neither shows nor calls back: answer it rather than leave the
        // web page waiting under nothing.
        Task { @MainActor [weak self, weak nav] in
            try? await Task.sleep(nanoseconds: 750_000_000)
            guard let self, !self.finished else { return }
            if nav?.presentingViewController == nil && nav?.isBeingPresented != true {
                self.finish(with: [
                    "status": "unavailable",
                    "reason": "presentation-refused"
                ])
            }
        }

        // Leaving the app (the app switcher, a call, Control Centre) can stop
        // the camera under the scanner; it picks up again on return.
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
    }

    /// Cancels this session and returns once its sheet is off screen.
    func forceCancel() async {
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            finish(with: ["status": "cancelled"]) {
                continuation.resume()
            }
        }
    }

    @objc private func appDidBecomeActive() {
        guard !finished, !enteringNumber else { return }
        resumeScanning()
    }

    private func resumeScanning() {
        guard !finished, let scanner, !scanner.isScanning else { return }
        do {
            try scanner.startScanning()
        } catch {
            finish(with: [
                "status": "unavailable",
                "reason": error.localizedDescription
            ])
        }
    }

    /// Type the number: a box for the digits over the paused camera. A
    /// number the check refuses comes back with the reason and what was
    /// typed; Cancel goes back to scanning.
    private func presentNumberEntry(text: String?, problem: TypedBarcode.Problem?, attempt: Int = 0) {
        guard !finished, let screen else { return }
        // The last box is still on its way out: ask again in a moment, for
        // up to two seconds, then go back to scanning.
        if screen.presentedViewController != nil {
            guard attempt < 20 else {
                enteringNumber = false
                resumeScanning()
                return
            }
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 100_000_000)
                self?.presentNumberEntry(text: text, problem: problem, attempt: attempt + 1)
            }
            return
        }
        enteringNumber = true
        scanner?.stopScanning()

        let alert = UIAlertController(
            title: "Type the barcode number",
            message: problem?.message ?? "The digits under the barcode.",
            preferredStyle: .alert
        )
        alert.addTextField { field in
            field.keyboardType = .numberPad
            field.text = text
            field.placeholder = "Barcode number"
            field.accessibilityLabel = "Barcode number"
        }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { [weak self] _ in
            guard let self else { return }
            self.enteringNumber = false
            self.resumeScanning()
        })
        let lookUp = UIAlertAction(title: "Look up", style: .default) { [weak self, weak alert] _ in
            guard let self else { return }
            let typed = alert?.textFields?.first?.text ?? ""
            switch TypedBarcode.read(typed) {
            case .success(let code):
                self.enteringNumber = false
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                self.finish(with: [
                    "status": "scanned",
                    "barcode": code,
                    "symbology": "typed"
                ])
            case .failure(let problem):
                UINotificationFeedbackGenerator().notificationOccurred(.error)
                self.presentNumberEntry(text: typed, problem: problem)
            }
        }
        alert.addAction(lookUp)
        alert.preferredAction = lookUp
        screen.present(alert, animated: true)
    }

    @objc private func handleCancel() {
        finish(with: ["status": "cancelled"])
    }

    @objc private func handleToggleTorch() {
        let next = !torchOn
        if setTorch(enabled: next) {
            torchOn = next
            torchButton?.image = UIImage(systemName: next ? "bolt.fill" : "bolt.slash.fill")
            torchButton?.accessibilityLabel = next ? "Turn flashlight off" : "Turn flashlight on"
            let impact = UIImpactFeedbackGenerator(style: .light)
            impact.impactOccurred()
        }
    }

    /// Ends the session once: stops the camera, dismisses the sheet, then
    /// answers the web page and runs `completion`, both after the sheet is
    /// off screen. A second call only runs its `completion`.
    private func finish(with payload: [String: Any], completion: (() -> Void)? = nil) {
        guard !finished else {
            completion?()
            return
        }
        finished = true
        NotificationCenter.default.removeObserver(
            self,
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
        let callback = onFinish
        onFinish = nil

        if torchOn {
            _ = setTorch(enabled: false)
            torchOn = false
        }
        scanner?.stopScanning()
        scanner?.delegate = nil

        if let nav = navController, nav.presentingViewController != nil {
            nav.dismiss(animated: true) {
                callback?(payload)
                completion?()
            }
        } else {
            callback?(payload)
            completion?()
        }
    }

    private func handleRecognizedItems(_ items: [RecognizedItem]) {
        guard !finished, !enteringNumber else { return }
        for item in items {
            if case .barcode(let barcode) = item,
               let raw = barcode.payloadStringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
               !raw.isEmpty {
                let generator = UINotificationFeedbackGenerator()
                generator.notificationOccurred(.success)
                finish(with: [
                    "status": "scanned",
                    "barcode": raw,
                    "symbology": barcode.observation.symbology.rawValue
                ])
                return
            }
        }
    }

    func dataScanner(
        _ dataScanner: DataScannerViewController,
        didAdd addedItems: [RecognizedItem],
        allItems: [RecognizedItem]
    ) {
        handleRecognizedItems(addedItems)
    }

    func dataScanner(
        _ dataScanner: DataScannerViewController,
        didTapOn item: RecognizedItem
    ) {
        handleRecognizedItems([item])
    }

    func dataScanner(
        _ dataScanner: DataScannerViewController,
        becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable
    ) {
        // Lost because the person left the app: keep the sheet, and
        // `appDidBecomeActive` starts the camera again on their return.
        if UIApplication.shared.applicationState != .active {
            return
        }
        finish(with: [
            "status": "unavailable",
            "reason": error.localizedDescription
        ])
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finish(with: ["status": "cancelled"])
    }

    private static var cameraHasTorch: Bool {
        AVCaptureDevice.default(for: .video)?.hasTorch == true
    }

    private func setTorch(enabled: Bool) -> Bool {
        guard let device = AVCaptureDevice.default(for: .video), device.hasTorch else {
            return false
        }
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            if enabled {
                try device.setTorchModeOn(level: AVCaptureDevice.maxAvailableTorchLevel)
            } else {
                device.torchMode = .off
            }
            return true
        } catch {
            return false
        }
    }
}
#endif
