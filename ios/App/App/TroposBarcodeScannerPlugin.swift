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
    /// - `{ status: "scanned", barcode: String, symbology: String }`
    /// - `{ status: "cancelled" }`
    /// - `{ status: "denied" }`
    /// - `{ status: "unsupported" }`
    /// - `{ status: "unavailable", reason: String }`
    @objc func scan(_ call: CAPPluginCall) {
        #if canImport(VisionKit)
        if #available(iOS 16.0, *) {
            Task { @MainActor in
                await self.runVisionKitScan(call)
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
    private func runVisionKitScan(_ call: CAPPluginCall) async {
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

        // Cancel any previous in-flight session cleanly before presenting a new one.
        if let previous = self.activeSession as? VisionKitBarcodeSession {
            previous.forceCancel()
            self.activeSession = nil
        }

        let session = VisionKitBarcodeSession(
            symbologies: Self.foodSymbologies,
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

#if canImport(VisionKit)
@available(iOS 16.0, *)
@MainActor
private final class VisionKitBarcodeSession: NSObject, DataScannerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private let symbologies: [VNBarcodeSymbology]
    private var onFinish: (([String: Any]) -> Void)?
    private weak var navController: UINavigationController?
    private weak var scanner: DataScannerViewController?
    private var torchButton: UIBarButtonItem?
    private var torchOn = false
    private var finished = false

    init(symbologies: [VNBarcodeSymbology], onFinish: @escaping ([String: Any]) -> Void) {
        self.symbologies = symbologies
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
        scannerVC.title = "Scan barcode"

        let closeItem = UIBarButtonItem(
            barButtonSystemItem: .close,
            target: self,
            action: #selector(handleCancel)
        )
        closeItem.accessibilityLabel = "Close"
        scannerVC.navigationItem.leftBarButtonItem = closeItem

        if Self.cameraHasTorch {
            let torchItem = UIBarButtonItem(
                image: UIImage(systemName: "bolt.slash.fill"),
                style: .plain,
                target: self,
                action: #selector(handleToggleTorch)
            )
            torchItem.tintColor = .white
            torchItem.accessibilityLabel = "Turn flashlight on"
            scannerVC.navigationItem.rightBarButtonItem = torchItem
            self.torchButton = torchItem
        }

        let nav = UINavigationController(rootViewController: scannerVC)
        nav.modalPresentationStyle = .fullScreen
        nav.presentationController?.delegate = self

        let appearance = UINavigationBarAppearance()
        appearance.configureWithTransparentBackground()
        appearance.titleTextAttributes = [.foregroundColor: UIColor.white]
        nav.navigationBar.standardAppearance = appearance
        nav.navigationBar.scrollEdgeAppearance = appearance
        nav.navigationBar.tintColor = .white

        self.scanner = scannerVC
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
    }

    func forceCancel() {
        finish(with: ["status": "cancelled"])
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

    private func finish(with payload: [String: Any]) {
        guard !finished else { return }
        finished = true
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
            }
        } else {
            callback?(payload)
        }
    }

    private func handleRecognizedItems(_ items: [RecognizedItem]) {
        guard !finished else { return }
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
